import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { issueAccessToken } from "@/lib/mobile-auth";
import type { OfflineOrderPayload } from "@/lib/mobile-order-sync";
import { POST } from "./route";

const databaseUrl = process.env.SYNC_TEST_DATABASE_URL;
if (!databaseUrl || !new URL(databaseUrl).pathname.startsWith("/bayaro_sync_test_")) {
  throw new Error("Use an isolated bayaro_sync_test_ database via SYNC_TEST_DATABASE_URL");
}
assert.equal(process.env.DATABASE_URL, databaseUrl, "DATABASE_URL must select the isolated test database before loading Prisma");
process.env.MOBILE_AUTH_SECRET = randomUUID();
const id = randomUUID();
const deviceId = `device-${id}`;
let businessId: string;
let userId: string;
let planId: string;
let outletId: string;
let employeeId: string;
let sessionId: string;
let productId: string;
let stockId: string;
let accessToken: string;

interface TestMutation {
  mutationId: string;
  entityId: string;
  entityType: string;
  operation: string;
  deviceId: string;
  clientCreatedAt: number;
  payload: OfflineOrderPayload;
}

before(async () => {
  const user = await prisma.user.create({ data: { email: `${id}@example.invalid`, name: "Sync test", password: "unused" } });
  userId = user.id;
  const business = await prisma.business.create({ data: { ownerId: userId, name: `Sync ${id}`, type: "RETAIL" } });
  businessId = business.id;
  const plan = await prisma.plan.create({ data: { name: id, displayName: "Test", maxOutlets: 1, maxEmployees: 1, features: [], price: 0 } });
  planId = plan.id;
  await prisma.subscription.create({ data: { businessId, planId, status: "active", currentPeriodEnd: new Date(Date.now() + 86_400_000) } });
  const outlet = await prisma.outlet.create({ data: { businessId, name: "Test outlet" } });
  outletId = outlet.id;
  const role = await prisma.role.create({ data: { businessId, name: "Cashier", permissions: ["pos.access"] } });
  const employee = await prisma.employee.create({ data: { businessId, userId, roleId: role.id, name: "Cashier", outlets: { create: { outletId } } } });
  employeeId = employee.id;
  const session = await prisma.mobileSession.create({ data: {
    businessId, userId, employeeId, selectedOutletId: outletId, deviceId, deviceName: "Test",
    refreshTokenHash: id, expiresAt: new Date(Date.now() + 86_400_000),
  } });
  sessionId = session.id;
  const product = await prisma.product.create({ data: { businessId, name: "Coffee", basePrice: 20000 } });
  productId = product.id;
  const stock = await prisma.stock.create({ data: { outletId, productId, quantity: 100 } });
  stockId = stock.id;
  await prisma.paymentMethod.create({ data: { businessId, type: "CASH", name: "Cash", isEnabled: true } });
  accessToken = await issueAccessToken({ sessionId, userId, businessId, employeeId, deviceId, outletId });
});

after(async () => {
  if (businessId) {
    await prisma.stockMovement.deleteMany({ where: { stock: { outlet: { businessId } } } });
    await prisma.stock.deleteMany({ where: { outlet: { businessId } } });
    await prisma.payment.deleteMany({ where: { businessId } });
    await prisma.order.deleteMany({ where: { businessId } });
    await prisma.product.deleteMany({ where: { businessId } });
    await prisma.outlet.deleteMany({ where: { businessId } });
    await prisma.paymentMethod.deleteMany({ where: { businessId } });
    await prisma.subscription.deleteMany({ where: { businessId } });
    await prisma.syncChange.deleteMany({ where: { businessId } });
    await prisma.business.delete({ where: { id: businessId } });
  }
  if (userId) await prisma.user.delete({ where: { id: userId } });
  if (planId) await prisma.plan.delete({ where: { id: planId } });
  await prisma.$disconnect();
});

function mutation(): TestMutation {
  const orderId = randomUUID();
  const createdAt = Date.now() - 3_600_000;
  return {
    mutationId: randomUUID(), entityId: orderId, entityType: "order", operation: "CREATE", deviceId, clientCreatedAt: createdAt,
    payload: {
      order: { id: orderId, outletId, employeeId, orderType: "TAKEAWAY", subtotal: 20000, discountAmount: 0,
        taxAmount: 0, serviceAmount: 0, totalAmount: 20000, paymentMethod: "CASH", paymentStatus: "PAID", createdAt },
      items: [{ id: randomUUID(), orderId, productId, productName: "Coffee", quantity: 1, unitPrice: 20000, subtotal: 20000, variants: [], toppings: [] }],
      payment: { method: "CASH", cashEntered: 25000 }, idempotencyKey: orderId,
    },
  };
}

async function push(m: TestMutation, token: string | undefined = "new-or-stale-offline-license", auth = accessToken) {
  const response = await POST(new NextRequest("http://localhost/api/v1/sync/push", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${auth}` },
    body: JSON.stringify({ mutations: [m], ...(token === "omit" ? {} : { licenseToken: token }) }),
  }));
  return { status: response.status, body: await response.json() };
}

async function assertStored(m: TestMutation) {
  const order = await prisma.order.findUniqueOrThrow({ where: { id: m.entityId }, include: { payment: true, items: true } });
  assert.equal(order.status, "PAID");
  assert.equal(order.totalAmount, 20000);
  assert.equal(order.createdAt.getTime(), m.payload.order.createdAt);
  assert.equal(order.payment?.status, "PAID");
  assert.ok(order.payment);
  assert.equal(order.payment.totalAmount, 20000);
  assert.equal(order.items[0].subtotal, 20000);
  assert.equal(await prisma.stockMovement.count({ where: { reference: m.entityId } }), 1);
  assert.equal((await prisma.syncMutation.findUniqueOrThrow({ where: { mutationId: m.mutationId } })).status, "accepted");
}

test("active authenticated store persists an older sale without relying on its offline token", async () => {
  const m = mutation();
  const before = (await prisma.stock.findUniqueOrThrow({ where: { id: stockId } })).quantity;
  const result = await push(m);
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.acceptedMutationIds, [m.mutationId]);
  await assertStored(m);
  assert.equal((await prisma.stock.findUniqueOrThrow({ where: { id: stockId } })).quantity, before - 1);
  assert.deepEqual((await push(m)).body.acceptedMutationIds, [m.mutationId]);
  assert.equal((await prisma.stock.findUniqueOrThrow({ where: { id: stockId } })).quantity, before - 1);
  await assertStored(m);
});

test("online sync does not require an offline license field", async () => {
  const m = mutation();
  assert.deepEqual((await push(m, "omit")).body.acceptedMutationIds, [m.mutationId]);
  await assertStored(m);
});

test("trial and grace stores can synchronize", async () => {
  try {
    for (const status of ["trial", "grace"]) {
      await prisma.subscription.update({ where: { businessId }, data: { status, trialEndsAt: new Date(Date.now() + 86_400_000), graceEndsAt: new Date(Date.now() + 86_400_000) } });
      const m = mutation();
      assert.deepEqual((await push(m)).body.acceptedMutationIds, [m.mutationId]);
      await assertStored(m);
    }
  } finally {
    await prisma.subscription.update({ where: { businessId }, data: { status: "active" } });
  }
});

test("license-only rejections retry the same mutation and persist the corrected payload", async () => {
  for (const errorCode of ["SUBSCRIPTION_EXPIRED", "OFFLINE_LICENSE_INVALID"]) {
    const m = mutation();
    await prisma.syncMutation.create({ data: {
      mutationId: m.mutationId, entityId: m.entityId, entityType: m.entityType, operation: m.operation,
      businessId, sessionId, deviceId, payload: { old: "obfuscated" }, status: "rejected", errorCode,
    } });
    assert.deepEqual((await push(m)).body.acceptedMutationIds, [m.mutationId]);
    await assertStored(m);
    const row = await prisma.syncMutation.findUniqueOrThrow({ where: { mutationId: m.mutationId } });
    assert.equal(row.errorCode, null);
    assert.deepEqual(row.payload, m.payload);
  }
});

test("inactive stores cannot insert sales; activation permits the same queued mutation", async () => {
  try {
    for (const status of ["expired", "suspended", "cancelled"]) {
      await prisma.subscription.update({ where: { businessId }, data: { status } });
      const m = mutation();
      const result = await push(m);
      assert.deepEqual(result.body.acceptedMutationIds, []);
      assert.equal(result.body.rejected[0].code, "SUBSCRIPTION_EXPIRED");
      assert.equal(await prisma.order.count({ where: { id: m.entityId } }), 0);
      await prisma.subscription.update({ where: { businessId }, data: { status: "active" } });
      assert.deepEqual((await push(m)).body.acceptedMutationIds, [m.mutationId]);
    }
  } finally {
    await prisma.subscription.update({ where: { businessId }, data: { status: "active" } });
  }
});

test("device, outlet, payload and total failures are not acknowledged", async () => {
  for (const code of ["DEVICE_MISMATCH", "OUTLET_ACCESS_DENIED", "INVALID_ORDER_TOTAL", "INVALID_ORDER_PAYLOAD", "PRODUCT_NOT_FOUND"]) {
    const m = mutation();
    if (code === "DEVICE_MISMATCH") m.deviceId = "another-device";
    if (code === "OUTLET_ACCESS_DENIED") m.payload.order.outletId = "another-outlet";
    if (code === "INVALID_ORDER_TOTAL") m.payload.order.totalAmount = 100;
    if (code === "INVALID_ORDER_PAYLOAD") m.payload.items = [];
    if (code === "PRODUCT_NOT_FOUND") m.payload.items[0].productId = "another-store-product";
    const result = await push(m);
    assert.deepEqual(result.body.acceptedMutationIds, []);
    assert.equal(result.body.rejected[0].code, code);
    assert.equal(await prisma.order.count({ where: { id: m.entityId } }), 0);
  }
});

test("corrected retry still rejects invalid totals and records its new error", async () => {
  const m = mutation();
  m.payload.order.totalAmount = 1;
  await prisma.syncMutation.create({ data: {
    mutationId: m.mutationId, entityId: m.entityId, entityType: m.entityType, operation: m.operation,
    businessId, sessionId, deviceId, payload: {}, status: "rejected", errorCode: "SUBSCRIPTION_EXPIRED",
  } });
  const result = await push(m);
  assert.deepEqual(result.body.acceptedMutationIds, []);
  assert.equal(result.body.rejected[0].code, "INVALID_ORDER_TOTAL");
  assert.equal(await prisma.order.count({ where: { id: m.entityId } }), 0);
  assert.equal((await prisma.syncMutation.findUniqueOrThrow({ where: { mutationId: m.mutationId } })).errorCode, "INVALID_ORDER_TOTAL");
});

test("store without a subscription cannot synchronize sales", async () => {
  const subscription = await prisma.subscription.findUniqueOrThrow({ where: { businessId } });
  await prisma.subscription.delete({ where: { businessId } });
  try {
    const m = mutation();
    const result = await push(m);
    assert.deepEqual(result.body.acceptedMutationIds, []);
    assert.equal(result.body.rejected[0].code, "SUBSCRIPTION_EXPIRED");
    assert.equal(await prisma.order.count({ where: { id: m.entityId } }), 0);
  } finally {
    await prisma.subscription.create({ data: subscription });
  }
});

test("accepted sale remains acknowledged after suspension without another stock movement", async () => {
  const m = mutation();
  assert.deepEqual((await push(m)).body.acceptedMutationIds, [m.mutationId]);
  try {
    await prisma.subscription.update({ where: { businessId }, data: { status: "suspended" } });
    assert.deepEqual((await push(m)).body.acceptedMutationIds, [m.mutationId]);
    await assertStored(m);
  } finally {
    await prisma.subscription.update({ where: { businessId }, data: { status: "active" } });
  }
});

test("non-license rejections remain rejected and mutation identity cannot be replaced", async () => {
  const m = mutation();
  await prisma.syncMutation.create({ data: {
    mutationId: m.mutationId, entityId: m.entityId, entityType: m.entityType, operation: m.operation,
    businessId, sessionId, deviceId, payload: m.payload, status: "rejected", errorCode: "INVALID_ORDER_TOTAL",
  } });
  assert.equal((await push(m)).body.rejected[0].code, "INVALID_ORDER_TOTAL");
  await prisma.syncMutation.update({ where: { mutationId: m.mutationId }, data: { errorCode: "SUBSCRIPTION_EXPIRED" } });
  m.entityId = randomUUID();
  assert.equal((await push(m)).body.rejected[0].code, "MUTATION_ID_CONFLICT");
});

test("invalid authentication cannot insert a transaction", async () => {
  const m = mutation();
  assert.equal((await push(m, "unused", "invalid")).status, 401);
  assert.equal(await prisma.order.count({ where: { id: m.entityId } }), 0);
});
