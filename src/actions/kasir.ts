"use server";

import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth";
import { logActivity } from "@/lib/logger";
import bcrypt from "bcryptjs";
import type { Prisma } from "@prisma/client";

// ─── Types ────────────────────────────────────────────────────

export type PosProduct = {
  id: string;
  name: string;
  image: string | null;
  basePrice: number;
  trackStock: boolean;
  stockQuantity: number | null;
  categoryId: string | null;
  categoryName: string | null;
  hasVariants: boolean;
  hasTopping: boolean;
  variantGroups: {
    id: string;
    name: string;
    isRequired: boolean;
    options: { id: string; name: string; priceAdjustment: number }[];
  }[];
  variants: { id: string; name: string; priceAdjustment: number }[];
  toppings: { id: string; name: string; price: number }[];
};

export type HeldOrderSummary = {
  id: string;
  orderNumber: string;
  orderType: string;
  tableId: string | null;
  tableName: string | null;
  customerName: string | null;
  itemCount: number;
  totalAmount: number;
  updatedAt: Date;
};

export type ShiftSummary = {
  shiftId: string;
  openedAt: Date;
  closedAt: Date | null;
  initialCash: number;
  closingCash: number | null;
  totalOrders: number;
  totalRevenue: number;
  cashRevenue: number;
  qrisRevenue: number;
  otherRevenue: number;
};

// ─── Private Helpers ──────────────────────────────────────────

async function recalculateOrderTotals(orderId: string): Promise<void> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      discountAmount: true,
      items: { select: { subtotal: true } },
      business: { select: { taxRate: true, serviceRate: true } },
    },
  });
  if (!order) return;

  const subtotal = order.items.reduce((sum, item) => sum + item.subtotal, 0);
  const taxRate = order.business.taxRate ?? 0;
  const serviceRate = order.business.serviceRate ?? 0;
  const taxAmount = Math.round(subtotal * (taxRate / 100));
  const serviceAmount = Math.round(subtotal * (serviceRate / 100));
  const totalAmount = Math.max(
    0,
    subtotal + taxAmount + serviceAmount - order.discountAmount
  );

  await prisma.order.update({
    where: { id: orderId },
    data: { subtotal, taxAmount, serviceAmount, totalAmount },
  });
}

async function decrementTrackedStockForOrder(
  tx: Prisma.TransactionClient,
  orderId: string,
  orderNumber: string,
  outletId: string,
  employeeId: string
) {
  const reference = `SALE:${orderNumber}`;
  const alreadyLogged = await tx.stockMovement.findFirst({
    where: { reference, stock: { outletId } },
    select: { id: true },
  });
  if (alreadyLogged) return;

  const items = await tx.orderItem.findMany({
    where: { orderId, product: { trackStock: true } },
    include: { product: { select: { name: true, trackStock: true } } },
  });

  for (const item of items) {
    let stock = await tx.stock.findFirst({
      where: {
        outletId,
        productId: item.productId,
        variantId: item.variantId ?? null,
      },
    });
    if (!stock && item.variantId) {
      stock = await tx.stock.findFirst({
        where: {
          outletId,
          productId: item.productId,
          variantId: null,
        },
      });
    }
    const currentQty = stock?.quantity ?? 0;
    const nextQty = currentQty - item.quantity;
    if (!stock || nextQty < 0) {
      throw new Error(`Stok ${item.product.name} tidak cukup (tersisa ${currentQty})`);
    }

    const updated = await tx.stock.update({
      where: { id: stock.id },
      data: { quantity: nextQty },
    });

    await tx.stockMovement.create({
      data: {
        stockId: updated.id,
        type: "OUT",
        quantity: -item.quantity,
        stockBefore: currentQty,
        stockAfter: nextQty,
        reference,
        note: "Pengurangan karena penjualan",
        createdBy: employeeId,
      },
    });
  }
}

// ─── Employee & PIN ────────────────────────────────────────────

export async function getEmployeeByUserId(userId: string) {
  return prisma.employee.findFirst({
    where: { userId, isActive: true },
    include: {
      role: true,
      outlets: {
        include: { outlet: true },
      },
    },
  });
}

export async function getAssignedOutlets(employeeId: string) {
  const rows = await prisma.employeeOutlet.findMany({
    where: { employeeId },
    include: { outlet: true },
  });
  return rows.map((r) => r.outlet);
}

export async function verifyPin(
  employeeId: string,
  pin: string
): Promise<{ ok: boolean; error?: string }> {
  const { verifyEmployeePin } = await import("@/lib/mobile-pin");
  const employee = await prisma.employee.findUnique({
    where: { id: employeeId },
    select: { pin: true },
  });
  if (!employee) return { ok: false, error: "Karyawan tidak ditemukan" };
  if (!employee.pin) return { ok: false, error: "PIN belum diatur" };

  const valid = await verifyEmployeePin(employeeId, employee.pin, pin);
  if (!valid) return { ok: false, error: "PIN salah" };
  return { ok: true };
}

// ─── CashierSession ────────────────────────────────────────────

export async function getActiveSession(
  employeeId: string,
  outletId: string
) {
  return prisma.cashierSession.findFirst({
    where: { employeeId, outletId, isOpen: true },
  });
}

export async function openSession(data: {
  employeeId: string;
  outletId: string;
  businessId: string;
  initialCash: number;
}): Promise<{ session?: unknown; error?: string }> {
  const existing = await prisma.cashierSession.findFirst({
    where: {
      employeeId: data.employeeId,
      outletId: data.outletId,
      isOpen: true,
    },
  });
  if (existing) return { error: "Sesi kasir sudah aktif" };

  const session = await prisma.cashierSession.create({
    data: {
      businessId: data.businessId,
      outletId: data.outletId,
      employeeId: data.employeeId,
      initialCash: data.initialCash,
      isOpen: true,
    },
  });
  return { session };
}

export async function closeSession(
  sessionId: string,
  data: { closingCash: number; note?: string }
): Promise<{
  ok: boolean;
  summary?: ShiftSummary;
  expectedCash?: number;
  difference?: number;
  cashSales?: number;
  error?: string;
}> {
  const session = await prisma.cashierSession.findUnique({
    where: { id: sessionId },
  });
  if (!session) return { ok: false, error: "Sesi tidak ditemukan" };
  if (!session.isOpen) return { ok: false, error: "Sesi sudah ditutup" };

  // Fetch all PAID orders in this session to compute cash sales
  const paidOrders = await prisma.order.findMany({
    where: { cashierSessionId: sessionId, status: "PAID" },
    include: { payment: true },
  });

  const cashSales = paidOrders
    .filter((o) => o.payment?.method.toUpperCase() === "CASH")
    .reduce((sum, o) => sum + o.totalAmount, 0);

  const expectedCash = session.initialCash + cashSales;
  const difference = data.closingCash - expectedCash;

  await prisma.cashierSession.update({
    where: { id: sessionId },
    data: {
      isOpen: false,
      closedAt: new Date(),
      closingCash: data.closingCash,
      note: data.note,
      expectedCash,
      difference,
    },
  });

  const summary = await getShiftSummary(sessionId);
  return { ok: true, summary, expectedCash, difference, cashSales };
}

export async function previewShiftClose(
  sessionId: string
): Promise<{
  ok: boolean;
  initialCash?: number;
  cashSales?: number;
  expectedCash?: number;
  error?: string;
}> {
  const session = await prisma.cashierSession.findUnique({
    where: { id: sessionId },
    select: { initialCash: true, isOpen: true },
  });
  if (!session) return { ok: false, error: "Sesi tidak ditemukan" };

  const paidOrders = await prisma.order.findMany({
    where: { cashierSessionId: sessionId, status: "PAID" },
    include: { payment: { select: { method: true } } },
  });

  const cashSales = paidOrders
    .filter((o) => o.payment?.method.toUpperCase() === "CASH")
    .reduce((sum, o) => sum + o.totalAmount, 0);

  const expectedCash = session.initialCash + cashSales;

  return { ok: true, initialCash: session.initialCash, cashSales, expectedCash };
}

// ─── Tables ────────────────────────────────────────────────────

export async function getTables(outletId: string) {
  return prisma.table.findMany({
    where: { outletId, isActive: true },
    orderBy: { sortOrder: "asc" },
  });
}

export async function getTableStatuses(outletId: string) {
  const tables = await prisma.table.findMany({
    where: { outletId, isActive: true },
    orderBy: { sortOrder: "asc" },
  });

  const activeOrders = await prisma.order.findMany({
    where: {
      outletId,
      tableId: { in: tables.map((t) => t.id) },
      status: { in: ["ACTIVE", "DRAFT"] },
      items: { some: {} },
    },
    select: {
      id: true,
      tableId: true,
      orderNumber: true,
      totalAmount: true,
      items: { select: { quantity: true } },
    },
    orderBy: { updatedAt: "desc" },
  });

  const orderByTable = new Map<string, (typeof activeOrders)[number]>();
  for (const ord of activeOrders) {
    if (ord.tableId && !orderByTable.has(ord.tableId)) {
      orderByTable.set(ord.tableId, ord);
    }
  }

  return tables.map((table) => {
    const activeOrder = orderByTable.get(table.id);
    const status: "AVAILABLE" | "OCCUPIED" | "BILL_REQUESTED" = activeOrder
      ? "OCCUPIED"
      : "AVAILABLE";
    return {
      tableId: table.id,
      tableName: table.name,
      status,
      orderId: activeOrder?.id ?? null,
      orderNumber: activeOrder?.orderNumber ?? null,
      totalAmount: activeOrder?.totalAmount ?? 0,
      itemCount:
        activeOrder?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0,
    };
  });
}

export async function getHeldOrders(outletId: string): Promise<HeldOrderSummary[]> {
  const orders = await prisma.order.findMany({
    where: {
      outletId,
      status: { in: ["DRAFT", "ACTIVE"] },
      items: { some: {} },
    },
    include: {
      table: { select: { name: true } },
      customer: { select: { name: true } },
      items: { select: { quantity: true } },
    },
    orderBy: { updatedAt: "desc" },
  });

  return orders.map((order) => ({
    id: order.id,
    orderNumber: order.orderNumber,
    orderType: order.orderType,
    tableId: order.tableId,
    tableName: order.table?.name ?? null,
    customerName: order.customer?.name ?? null,
    itemCount: order.items.reduce((sum, item) => sum + item.quantity, 0),
    totalAmount: order.totalAmount,
    updatedAt: order.updatedAt,
  }));
}

export async function cancelDraftOrder(
  orderId: string
): Promise<{ ok: boolean; error?: string }> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { id: true, status: true },
  });
  if (!order) return { ok: false, error: "Pesanan tidak ditemukan" };
  if (order.status === "PAID") {
    return { ok: false, error: "Pesanan yang sudah dibayar tidak dapat dibatalkan" };
  }

  await prisma.$transaction(async (tx) => {
    await tx.payment.deleteMany({
      where: { orderId, status: { not: "PAID" } },
    });
    await tx.orderPromo.deleteMany({ where: { orderId } });
    await tx.orderItem.deleteMany({ where: { orderId } });
    await tx.order.delete({ where: { id: orderId } });
  });
  return { ok: true };
}

// ─── Orders ────────────────────────────────────────────────────

async function generateOrderNumber(outletId: string, businessId?: string): Promise<string> {
  const { jakartaDateKey } = await import("@/lib/mobile-shift");
  const dateStr = jakartaDateKey(new Date());
  const yyyymmdd = dateStr.replace(/-/g, "");

  let template = "TRX-{YYYYMMDD}-{SEQ}";
  if (businessId) {
    const settings = await prisma.businessSettings.findUnique({
      where: { businessId },
      select: { receiptNumberFormat: true },
    });
    if (settings?.receiptNumberFormat?.trim()) {
      template = settings.receiptNumberFormat.trim();
    }
  }

  const withDate = template.replace(/\{YYYYMMDD\}/g, yyyymmdd);
  const seqToken = "{SEQ}";
  const seqIdx = withDate.indexOf(seqToken);
  const prefix = seqIdx >= 0 ? withDate.slice(0, seqIdx) : `${withDate}-`;
  const suffix = seqIdx >= 0 ? withDate.slice(seqIdx + seqToken.length) : "";

  const latestOrder = await prisma.order.findFirst({
    where: {
      outletId,
      orderNumber: {
        startsWith: prefix,
        ...(suffix ? { endsWith: suffix } : {}),
      },
    },
    orderBy: { orderNumber: "desc" },
    select: { orderNumber: true },
  });

  let lastSeq = 0;
  if (latestOrder) {
    const rawMiddle = latestOrder.orderNumber.slice(
      prefix.length,
      suffix ? latestOrder.orderNumber.length - suffix.length : undefined
    );
    lastSeq = parseInt(rawMiddle, 10) || 0;
  }

  const seq = String(lastSeq + 1).padStart(4, "0");
  return `${prefix}${seq}${suffix}`;
}

export async function getOrCreateDraftOrder(data: {
  businessId: string;
  outletId: string;
  employeeId: string;
  sessionId: string;
  tableId?: string;
  orderType: "DINE_IN" | "TAKEAWAY";
}): Promise<{ order?: unknown; error?: string }> {
  // If tableId provided, check for existing DRAFT/ACTIVE order on this table
  if (data.tableId) {
    const existing = await prisma.order.findFirst({
      where: {
        tableId: data.tableId,
        status: { in: ["DRAFT", "ACTIVE"] },
      },
      include: {
        items: {
          include: {
            toppings: true,
          },
        },
        payment: true,
      },
    });
    if (existing) return { order: existing };
  }

  const orderNumber = await generateOrderNumber(data.outletId, data.businessId);

  const order = await prisma.order.create({
    data: {
      businessId: data.businessId,
      outletId: data.outletId,
      employeeId: data.employeeId,
      cashierSessionId: data.sessionId,
      tableId: data.tableId,
      orderNumber,
      orderType: data.orderType,
      status: "DRAFT",
    },
    include: {
      items: {
        include: {
          toppings: true,
        },
      },
      payment: true,
    },
  });

  return { order };
}

export async function getOrderWithItems(orderId: string) {
  return prisma.order.findUnique({
    where: { id: orderId },
    include: {
      items: {
        include: {
          toppings: true,
          variants: true,
          variant: { select: { id: true, name: true } },
        },
      },
      payment: true,
      promos: {
        include: {
          promo: true,
        },
      },
      customer: { select: { id: true, name: true, phone: true } },
    },
  });
}

type ItemSelectionInput = {
  variantId?: string;
  variantSelections?: Array<{ groupId: string; optionId: string }>;
  toppingIds?: string[];
};

async function resolveOrderItemPricing(
  product: {
    basePrice: number;
    variantGroups: Array<{
      isRequired: boolean;
      masterVariant: {
        id: string;
        name: string;
        options: Array<{ id: string; name: string; priceAdjustment: number }>;
      };
    }>;
  },
  selection: ItemSelectionInput
): Promise<
  | {
      ok: true;
      variantName?: string;
      price: number;
      selectedVariantSnapshots: Array<{
        masterVariantId: string;
        masterVariantOptionId: string;
        groupName: string;
        optionName: string;
        priceAdjustment: number;
      }>;
      toppings: { id: string; name: string; price: number }[];
    }
  | { ok: false; error: string }
> {
  let variantName: string | undefined;
  let priceAdjustment = 0;
  let selectedVariantSnapshots: Array<{
    masterVariantId: string;
    masterVariantOptionId: string;
    groupName: string;
    optionName: string;
    priceAdjustment: number;
  }> = [];

  if (product.variantGroups.length > 0) {
    const selections = selection.variantSelections ?? [];
    const selectionMap = new Map(selections.map((s) => [s.groupId, s.optionId]));
    const missingGroup = product.variantGroups.find(
      (group) => group.isRequired && !selectionMap.get(group.masterVariant.id)
    );
    if (missingGroup) {
      return { ok: false, error: `Pilih varian ${missingGroup.masterVariant.name} terlebih dahulu` };
    }

    selectedVariantSnapshots = product.variantGroups
      .map((group) => {
        const optionId = selectionMap.get(group.masterVariant.id);
        if (!optionId) return null;
        const option = group.masterVariant.options.find((itemOption) => itemOption.id === optionId);
        if (!option) return null;
        return {
          masterVariantId: group.masterVariant.id,
          masterVariantOptionId: option.id,
          groupName: group.masterVariant.name,
          optionName: option.name,
          priceAdjustment: option.priceAdjustment,
        };
      })
      .filter((snapshot): snapshot is NonNullable<typeof snapshot> => Boolean(snapshot));

    if (selectedVariantSnapshots.length !== selections.length) {
      return { ok: false, error: "Pilihan varian tidak valid untuk produk ini" };
    }

    priceAdjustment = selectedVariantSnapshots.reduce((sum, s) => sum + s.priceAdjustment, 0);
    variantName = selectedVariantSnapshots
      .map((s) => `${s.groupName}: ${s.optionName}`)
      .join(", ");
  }

  if (selection.variantId && selectedVariantSnapshots.length === 0) {
    const variant = await prisma.productVariant.findUnique({
      where: { id: selection.variantId },
      select: { id: true, name: true, priceAdjustment: true },
    });
    if (!variant) return { ok: false, error: "Varian tidak ditemukan" };
    variantName = variant.name;
    priceAdjustment = variant.priceAdjustment;
  }

  let toppings: { id: string; name: string; price: number }[] = [];
  if (selection.toppingIds && selection.toppingIds.length > 0) {
    toppings = await prisma.productTopping.findMany({
      where: { id: { in: selection.toppingIds } },
      select: { id: true, name: true, price: true },
    });
  }

  const toppingTotal = toppings.reduce((sum, topping) => sum + topping.price, 0);
  const price = product.basePrice + priceAdjustment + toppingTotal;
  return { ok: true, variantName, price, selectedVariantSnapshots, toppings };
}

export async function addOrderItem(
  orderId: string,
  item: {
    productId: string;
    variantId?: string;
    variantSelections?: Array<{ groupId: string; optionId: string }>;
    toppingIds?: string[];
    quantity: number;
    notes?: string;
  }
): Promise<{ ok: boolean; error?: string }> {
  const [order, product] = await Promise.all([
    prisma.order.findUnique({
      where: { id: orderId },
      select: { id: true, outletId: true, status: true },
    }),
    prisma.product.findUnique({
      where: { id: item.productId },
      select: {
        id: true,
        name: true,
        basePrice: true,
        trackStock: true,
        variantGroups: {
          include: {
            masterVariant: {
              include: { options: { where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] } },
            },
          },
          orderBy: { sortOrder: "asc" },
        },
      },
    }),
  ]);
  if (!order) return { ok: false, error: "Pesanan tidak ditemukan" };
  if (order.status === "PAID") return { ok: false, error: "Pesanan sudah dibayar" };
  if (!product) return { ok: false, error: "Produk tidak ditemukan" };

  if (product.trackStock) {
    let stock = await prisma.stock.findFirst({
      where: {
        outletId: order.outletId,
        productId: item.productId,
        variantId: item.variantId ?? null,
      },
      select: { quantity: true },
    });
    if (!stock && item.variantId) {
      stock = await prisma.stock.findFirst({
        where: { outletId: order.outletId, productId: item.productId, variantId: null },
        select: { quantity: true },
      });
    }
    const existingQtyInOrder = await prisma.orderItem.aggregate({
      where: { orderId, productId: item.productId },
      _sum: { quantity: true },
    });
    const inCart = existingQtyInOrder._sum.quantity ?? 0;
    const available = stock?.quantity ?? 0;
    if (inCart + item.quantity > available) {
      return {
        ok: false,
        error: available <= 0 ? `Stok ${product.name} habis` : `Stok ${product.name} tersisa ${available}`,
      };
    }
  }

  const resolved = await resolveOrderItemPricing(product, item);
  if (!resolved.ok) return resolved;

  const subtotal = resolved.price * item.quantity;

  await prisma.orderItem.create({
    data: {
      orderId,
      productId: item.productId,
      variantId: item.variantId,
      name: product.name,
      variantName: resolved.variantName ?? null,
      price: resolved.price,
      quantity: item.quantity,
      subtotal,
      notes: item.notes,
      variants: {
        create: resolved.selectedVariantSnapshots.map((snapshot) => ({
          masterVariantId: snapshot.masterVariantId,
          masterVariantOptionId: snapshot.masterVariantOptionId,
          groupName: snapshot.groupName,
          optionName: snapshot.optionName,
          priceAdjustment: snapshot.priceAdjustment,
        })),
      },
      toppings: {
        create: resolved.toppings.map((t) => ({
          toppingId: t.id,
          name: t.name,
          price: t.price,
        })),
      },
    },
  });

  await recalculateOrderTotals(orderId);
  return { ok: true };
}

export async function updateOrderItem(
  orderItemId: string,
  updates: {
    variantId?: string;
    variantSelections?: Array<{ groupId: string; optionId: string }>;
    toppingIds?: string[];
    quantity: number;
    notes?: string;
  }
): Promise<{ ok: boolean; error?: string }> {
  const existing = await prisma.orderItem.findUnique({
    where: { id: orderItemId },
    include: {
      order: { select: { id: true, outletId: true, status: true } },
      product: {
        select: {
          id: true,
          name: true,
          basePrice: true,
          trackStock: true,
          variantGroups: {
            include: {
              masterVariant: {
                include: {
                  options: {
                    where: { isActive: true },
                    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
                  },
                },
              },
            },
            orderBy: { sortOrder: "asc" },
          },
        },
      },
    },
  });

  if (!existing) return { ok: false, error: "Item tidak ditemukan" };
  if (existing.order.status === "PAID") {
    return { ok: false, error: "Pesanan sudah dibayar" };
  }

  const nextQty = Math.max(1, Math.floor(updates.quantity || 1));

  if (existing.product.trackStock) {
    let stock = await prisma.stock.findFirst({
      where: {
        outletId: existing.order.outletId,
        productId: existing.productId,
        variantId: updates.variantId ?? null,
      },
      select: { quantity: true },
    });
    if (!stock && updates.variantId) {
      stock = await prisma.stock.findFirst({
        where: { outletId: existing.order.outletId, productId: existing.productId, variantId: null },
        select: { quantity: true },
      });
    }
    const otherItems = await prisma.orderItem.aggregate({
      where: {
        orderId: existing.orderId,
        productId: existing.productId,
        id: { not: orderItemId },
      },
      _sum: { quantity: true },
    });
    const available = stock?.quantity ?? 0;
    if ((otherItems._sum.quantity ?? 0) + nextQty > available) {
      return {
        ok: false,
        error: `Stok ${existing.product.name} hanya tersisa ${available}`,
      };
    }
  }

  const resolved = await resolveOrderItemPricing(existing.product, updates);
  if (!resolved.ok) return resolved;

  const trimmedNote = updates.notes?.trim().slice(0, 160) || null;

  await prisma.$transaction(async (tx) => {
    await tx.orderItemVariant.deleteMany({ where: { orderItemId } });
    await tx.orderItemTopping.deleteMany({ where: { orderItemId } });
    await tx.orderItem.update({
      where: { id: orderItemId },
      data: {
        variantId: updates.variantId ?? null,
        variantName: resolved.variantName ?? null,
        price: resolved.price,
        quantity: nextQty,
        subtotal: resolved.price * nextQty,
        notes: trimmedNote,
        variants: {
          create: resolved.selectedVariantSnapshots.map((snapshot) => ({
            masterVariantId: snapshot.masterVariantId,
            masterVariantOptionId: snapshot.masterVariantOptionId,
            groupName: snapshot.groupName,
            optionName: snapshot.optionName,
            priceAdjustment: snapshot.priceAdjustment,
          })),
        },
        toppings: {
          create: resolved.toppings.map((t) => ({
            toppingId: t.id,
            name: t.name,
            price: t.price,
          })),
        },
      },
    });
  });

  await recalculateOrderTotals(existing.orderId);
  return { ok: true };
}

export async function updateOrderItemQty(
  orderItemId: string,
  quantity: number
): Promise<{ ok: boolean; error?: string }> {
  const orderItem = await prisma.orderItem.findUnique({
    where: { id: orderItemId },
    include: {
      order: { select: { outletId: true } },
      product: { select: { id: true, name: true, trackStock: true } },
    },
  });
  if (!orderItem) return { ok: false, error: "Item tidak ditemukan" };

  if (quantity <= 0) {
    await prisma.orderItem.delete({ where: { id: orderItemId } });
  } else {
    if (quantity > orderItem.quantity && orderItem.product.trackStock) {
      let stock = await prisma.stock.findFirst({
        where: {
          outletId: orderItem.order.outletId,
          productId: orderItem.productId,
          variantId: orderItem.variantId ?? null,
        },
        select: { quantity: true },
      });
      if (!stock && orderItem.variantId) {
        stock = await prisma.stock.findFirst({
          where: {
            outletId: orderItem.order.outletId,
            productId: orderItem.productId,
            variantId: null,
          },
          select: { quantity: true },
        });
      }
      const otherItems = await prisma.orderItem.aggregate({
        where: {
          orderId: orderItem.orderId,
          productId: orderItem.productId,
          id: { not: orderItemId },
        },
        _sum: { quantity: true },
      });
      const available = stock?.quantity ?? 0;
      const totalRequested = (otherItems._sum.quantity ?? 0) + quantity;
      if (totalRequested > available) {
        return {
          ok: false,
          error: `Stok ${orderItem.product.name} hanya tersisa ${available}`,
        };
      }
    }

    await prisma.orderItem.update({
      where: { id: orderItemId },
      data: {
        quantity,
        subtotal: orderItem.price * quantity,
      },
    });
  }

  await recalculateOrderTotals(orderItem.orderId);
  return { ok: true };
}

export async function removeOrderItem(
  orderItemId: string
): Promise<{ ok: boolean }> {
  const orderItem = await prisma.orderItem.findUnique({
    where: { id: orderItemId },
    select: { orderId: true },
  });
  if (!orderItem) return { ok: false };

  await prisma.orderItem.delete({ where: { id: orderItemId } });
  await recalculateOrderTotals(orderItem.orderId);
  return { ok: true };
}

export async function updateOrderItemNote(
  orderItemId: string,
  notes: string
): Promise<{ ok: boolean; error?: string }> {
  const trimmed = notes.trim().slice(0, 160);
  const existing = await prisma.orderItem.findUnique({
    where: { id: orderItemId },
    select: { id: true },
  });
  if (!existing) return { ok: false, error: "Item tidak ditemukan" };

  await prisma.orderItem.update({
    where: { id: orderItemId },
    data: { notes: trimmed || null },
  });
  return { ok: true };
}

export async function voidOrder(
  orderId: string,
  reason: string,
  pin: string,
  employeeId: string
): Promise<{ ok: boolean; error?: string }> {
  const pinResult = await verifyPin(employeeId, pin);
  if (!pinResult.ok) return { ok: false, error: pinResult.error };

  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order) return { ok: false, error: "Order tidak ditemukan" };
  if (order.status === "PAID") return { ok: false, error: "Order sudah dibayar, tidak bisa di-void" };

  await prisma.order.update({
    where: { id: orderId },
    data: { status: "VOID", voidReason: reason },
  });

  await logActivity({
    action: "VOID_ORDER",
    businessId: order.businessId,
    entityType: "ORDER",
    entityId: order.id,
    details: { orderNumber: order.orderNumber, reason, authorizedBy: employeeId }
  });

  return { ok: true };
}

// ─── Payment ───────────────────────────────────────────────────

async function syncCustomerOrderStats(customerId: string | null) {
  if (!customerId) return;
  const paidOrders = await prisma.order.findMany({
    where: { customerId, status: "PAID" },
    select: { totalAmount: true, createdAt: true },
    orderBy: { createdAt: "desc" },
  });
  await prisma.customer.update({
    where: { id: customerId },
    data: {
      totalVisits: paidOrders.length,
      totalSpent: paidOrders.reduce((sum, o) => sum + o.totalAmount, 0),
      lastVisit: paidOrders[0]?.createdAt ?? null,
    },
  });
}

export async function processPayment(data: {
  orderId: string;
  employeeId: string;
  method: string;
  cashEntered?: number;
  referenceNo?: string;
  paymentMethodId?: string;
  settleImmediately?: boolean;
}): Promise<{ payment?: unknown; qrUrl?: string; externalId?: string; error?: string }> {
  try {
    const order = await prisma.order.findUnique({
      where: { id: data.orderId },
      select: {
        id: true,
        status: true,
        totalAmount: true,
        businessId: true,
        outletId: true,
        orderNumber: true,
        customerId: true,
        payment: { select: { id: true, status: true } },
      },
    });
    if (!order) return { error: "Order tidak ditemukan" };
    if (order.status === "PAID" || order.payment?.status === "PAID") {
      return { error: "Pesanan ini sudah dibayar lunas" };
    }
    if (order.status !== "DRAFT" && order.status !== "ACTIVE") {
      return { error: "Order tidak dalam status yang bisa dibayar" };
    }

    const methodUpper = data.method.toUpperCase();
    const isQrisType = methodUpper === "QRIS" || methodUpper === "QRIS_STATIC";

    // CASH: always settle immediately
    if (methodUpper === "CASH") {
      if (data.cashEntered == null || data.cashEntered < order.totalAmount) {
        return { error: "Uang yang diterima kurang" };
      }

      const changeAmount = data.cashEntered - order.totalAmount;

      const payment = await prisma.$transaction(async (tx) => {
        const upsertedPayment = await tx.payment.upsert({
          where: { orderId: data.orderId },
          update: {
            employeeId: data.employeeId,
            method: "CASH",
            totalAmount: order.totalAmount,
            cashEntered: data.cashEntered,
            changeAmount,
            referenceNo: data.referenceNo ?? null,
            externalId: null,
            qrUrl: null,
            status: "PAID",
            paidAt: new Date(),
          },
          create: {
            orderId: data.orderId,
            businessId: order.businessId,
            outletId: order.outletId,
            employeeId: data.employeeId,
            method: "CASH",
            totalAmount: order.totalAmount,
            cashEntered: data.cashEntered,
            changeAmount,
            referenceNo: data.referenceNo,
            status: "PAID",
          },
        });

        await tx.order.update({
          where: { id: data.orderId },
          data: { status: "PAID", paidAt: new Date() },
        });

        await decrementTrackedStockForOrder(tx, data.orderId, order.orderNumber, order.outletId, data.employeeId);
        return upsertedPayment;
      });

      await syncCustomerOrderStats(order.customerId);
      return { payment };
    }

    // Check paymentMethod record if provided
    const paymentMethod = data.paymentMethodId
      ? await prisma.paymentMethod.findUnique({
          where: { id: data.paymentMethodId },
          select: { provider: true, apiKey: true, apiSecret: true, qrisImage: true },
        })
      : null;

    const isDynamicGateway = Boolean(
      isQrisType &&
        paymentMethod?.apiKey &&
        paymentMethod.provider &&
        paymentMethod.provider !== "CUSTOM"
    );

    // Gateway-based QRIS Dynamic (MIDTRANS or XENDIT)
    if (isDynamicGateway && paymentMethod?.apiKey) {
      const { createMidtransTransaction, createXenditInvoice } = await import(
        "@/lib/payment-gateway"
      );

      const business = await prisma.business.findUnique({
        where: { id: order.businessId },
        select: { email: true, name: true },
      });

      const customerEmail = business?.email ?? "pos@bayaro.id";
      const customerName = business?.name ?? "POS";

      let result;
      if (paymentMethod.provider === "MIDTRANS") {
        result = await createMidtransTransaction({
          provider: "MIDTRANS",
          orderNumber: order.orderNumber,
          amount: order.totalAmount,
          customerName,
          customerEmail,
          apiKey: paymentMethod.apiKey,
          apiSecret: paymentMethod.apiSecret ?? undefined,
          sandbox: true,
        });
      } else if (paymentMethod.provider === "XENDIT") {
        result = await createXenditInvoice({
          provider: "XENDIT",
          orderNumber: order.orderNumber,
          amount: order.totalAmount,
          customerName,
          customerEmail,
          apiKey: paymentMethod.apiKey,
          apiSecret: paymentMethod.apiSecret ?? undefined,
          sandbox: true,
        });
      } else {
        return { error: "Provider gateway tidak didukung" };
      }

      const payment = await prisma.payment.upsert({
        where: { orderId: data.orderId },
        update: {
          employeeId: data.employeeId,
          method: methodUpper,
          totalAmount: order.totalAmount,
          cashEntered: null,
          changeAmount: null,
          referenceNo: data.referenceNo ?? null,
          status: "PENDING",
          externalId: result.externalId,
          qrUrl: result.qrUrl,
        },
        create: {
          orderId: data.orderId,
          businessId: order.businessId,
          outletId: order.outletId,
          employeeId: data.employeeId,
          method: methodUpper,
          totalAmount: order.totalAmount,
          referenceNo: data.referenceNo,
          status: "PENDING",
          externalId: result.externalId,
          qrUrl: result.qrUrl,
        },
      });

      return { payment, qrUrl: result.qrUrl, externalId: result.externalId };
    }

    // Manual Non-Cash (QRIS_STATIC, BANK_TRANSFER, EDC, etc.)
    // When cashier clicks "Konfirmasi Pembayaran Lunas", settle immediately (default true)
    const shouldSettleNow = data.settleImmediately !== false;
    if (shouldSettleNow) {
      const payment = await prisma.$transaction(async (tx) => {
        const upsertedPayment = await tx.payment.upsert({
          where: { orderId: data.orderId },
          update: {
            employeeId: data.employeeId,
            method: methodUpper,
            totalAmount: order.totalAmount,
            cashEntered: null,
            changeAmount: null,
            referenceNo: data.referenceNo ?? null,
            externalId: null,
            qrUrl: paymentMethod?.qrisImage ?? null,
            status: "PAID",
            paidAt: new Date(),
          },
          create: {
            orderId: data.orderId,
            businessId: order.businessId,
            outletId: order.outletId,
            employeeId: data.employeeId,
            method: methodUpper,
            totalAmount: order.totalAmount,
            referenceNo: data.referenceNo,
            qrUrl: paymentMethod?.qrisImage ?? undefined,
            status: "PAID",
          },
        });

        await tx.order.update({
          where: { id: data.orderId },
          data: { status: "PAID", paidAt: new Date() },
        });

        await decrementTrackedStockForOrder(tx, data.orderId, order.orderNumber, order.outletId, data.employeeId);
        return upsertedPayment;
      });

      await syncCustomerOrderStats(order.customerId);
      return { payment };
    }

    // Fallback pending static QR step (only when settleImmediately === false)
    const payment = await prisma.payment.upsert({
      where: { orderId: data.orderId },
      update: {
        employeeId: data.employeeId,
        method: methodUpper,
        totalAmount: order.totalAmount,
        referenceNo: data.referenceNo ?? null,
        status: "PENDING",
        qrUrl: paymentMethod?.qrisImage ?? null,
      },
      create: {
        orderId: data.orderId,
        businessId: order.businessId,
        outletId: order.outletId,
        employeeId: data.employeeId,
        method: methodUpper,
        totalAmount: order.totalAmount,
        referenceNo: data.referenceNo,
        status: "PENDING",
        qrUrl: paymentMethod?.qrisImage ?? undefined,
      },
    });

    return { payment, qrUrl: paymentMethod?.qrisImage ?? undefined };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { error: `Gagal memproses pembayaran: ${message}` };
  }
}

export async function confirmQrisPayment(
  paymentId: string,
  employeeId: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    const payment = await prisma.payment.findUnique({
      where: { id: paymentId },
      select: { orderId: true, status: true, employeeId: true },
    });

    if (!payment) return { ok: false, error: "Payment tidak ditemukan" };
    if (payment.status === "PAID") return { ok: false, error: "Payment sudah dibayar" };

    await prisma.$transaction(async (tx) => {
      await tx.payment.update({
        where: { id: paymentId },
        data: { status: "PAID", paidAt: new Date() },
      });

      const paidOrderInTx = await tx.order.update({
        where: { id: payment.orderId },
        data: { status: "PAID", paidAt: new Date() },
        select: { id: true, orderNumber: true, outletId: true },
      });

      await decrementTrackedStockForOrder(tx, paidOrderInTx.id, paidOrderInTx.orderNumber, paidOrderInTx.outletId, employeeId);
    });

    const paidOrder = await prisma.order.findUnique({
      where: { id: payment.orderId },
      select: { customerId: true },
    });
    await syncCustomerOrderStats(paidOrder?.customerId ?? null);

    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: `Gagal konfirmasi payment: ${message}` };
  }
}

export async function checkPaymentStatus(
  paymentId: string
): Promise<{ status: string; error?: string }> {
  try {
    const payment = await prisma.payment.findUnique({
      where: { id: paymentId },
      select: { status: true },
    });

    if (!payment) return { status: "NOT_FOUND", error: "Payment tidak ditemukan" };
    return { status: payment.status };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { status: "ERROR", error: message };
  }
}

// ─── Products for POS ─────────────────────────────────────────

export async function getPosProducts(
  businessId: string,
  outletId?: string
): Promise<PosProduct[]> {
  const products = await prisma.product.findMany({
    where: { businessId, isActive: true },
    include: {
      category: { select: { id: true, name: true } },
      stocks: outletId
        ? {
            where: { outletId, variantId: null },
            select: { quantity: true },
            take: 1,
          }
        : false,
      variants: {
        where: { isActive: true },
        select: { id: true, name: true, priceAdjustment: true },
        orderBy: { sortOrder: "asc" },
      },
      variantGroups: {
        where: { masterVariant: { isActive: true } },
        include: {
          masterVariant: {
            include: {
              options: {
                where: { isActive: true },
                orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
              },
            },
          },
        },
        orderBy: { sortOrder: "asc" },
      },
      toppings: {
        where: { isActive: true },
        select: { id: true, name: true, price: true },
      },
    },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });

  return products.map((p) => {
    const stockRow = Array.isArray(p.stocks) ? p.stocks[0] : undefined;
    return {
      id: p.id,
      name: p.name,
      image: p.image ?? null,
      basePrice: p.basePrice,
      trackStock: p.trackStock,
      stockQuantity: p.trackStock ? (stockRow?.quantity ?? 0) : null,
      categoryId: p.categoryId ?? null,
      categoryName: p.category?.name ?? null,
      hasVariants: p.variantGroups.length > 0 || p.variants.length > 0,
      hasTopping: p.toppings.length > 0,
      variantGroups: p.variantGroups.map((group) => ({
        id: group.masterVariant.id,
        name: group.masterVariant.name,
        isRequired: group.isRequired,
        options: group.masterVariant.options.map((option) => ({
          id: option.id,
          name: option.name,
          priceAdjustment: option.priceAdjustment,
        })),
      })),
      variants: p.variants,
      toppings: p.toppings,
    };
  });
}

export async function getPosCategories(businessId: string) {
  return prisma.category.findMany({
    where: { businessId, isActive: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
}

// ─── Laporan ──────────────────────────────────────────────────

export async function getShiftSummary(
  sessionId: string
): Promise<ShiftSummary> {
  const session = await prisma.cashierSession.findUnique({
    where: { id: sessionId },
    include: {
      orders: {
        where: { status: "PAID" },
        include: { payment: true },
      },
    },
  });

  if (!session) {
    throw new Error("Sesi tidak ditemukan");
  }

  const paidOrders = session.orders;
  const totalOrders = paidOrders.length;
  const totalRevenue = paidOrders.reduce((sum, o) => sum + o.totalAmount, 0);

  let cashRevenue = 0;
  let qrisRevenue = 0;
  let otherRevenue = 0;

  for (const order of paidOrders) {
    if (!order.payment) continue;
    const method = order.payment.method.toUpperCase();
    if (method === "CASH") cashRevenue += order.totalAmount;
    else if (method === "QRIS" || method === "QRIS_STATIC") qrisRevenue += order.totalAmount;
    else otherRevenue += order.totalAmount;
  }

  return {
    shiftId: session.id,
    openedAt: session.openedAt,
    closedAt: session.closedAt,
    initialCash: session.initialCash,
    closingCash: session.closingCash,
    totalOrders,
    totalRevenue,
    cashRevenue,
    qrisRevenue,
    otherRevenue,
  };
}

export async function getShiftOrders(sessionId: string) {
  return prisma.order.findMany({
    where: { cashierSessionId: sessionId, status: "PAID" },
    include: {
      table: { select: { name: true } },
      customer: { select: { name: true } },
      items: {
        include: {
          toppings: true,
        },
      },
      payment: true,
    },
    orderBy: { paidAt: "desc" },
  });
}

export async function getHourlyStats(
  sessionId: string
): Promise<{ hour: number; count: number; total: number }[]> {
  const orders = await prisma.order.findMany({
    where: { cashierSessionId: sessionId, status: "PAID" },
    select: { paidAt: true, totalAmount: true },
  });

  const hourMap = new Map<number, { count: number; total: number }>();

  for (const order of orders) {
    if (!order.paidAt) continue;
    const hour = new Date(order.paidAt).getHours();
    const existing = hourMap.get(hour) ?? { count: 0, total: 0 };
    hourMap.set(hour, {
      count: existing.count + 1,
      total: existing.total + order.totalAmount,
    });
  }

  const result: { hour: number; count: number; total: number }[] = [];
  for (let h = 0; h < 24; h++) {
    const data = hourMap.get(h) ?? { count: 0, total: 0 };
    result.push({ hour: h, ...data });
  }

  return result;
}

export type ReportScope = "SHIFT" | "TODAY" | "ALL";

export async function getPosTransactionReport(params: {
  sessionId?: string;
  outletId: string;
  scope: ReportScope;
}) {
  const { jakartaDayRange } = await import("@/lib/expenses");
  const { jakartaDateKey } = await import("@/lib/mobile-shift");

  const session = params.sessionId
    ? await prisma.cashierSession.findUnique({
        where: { id: params.sessionId },
        select: { id: true, openedAt: true, closedAt: true, initialCash: true, closingCash: true },
      })
    : null;

  let where: Prisma.OrderWhereInput;
  if (params.scope === "SHIFT") {
    if (!params.sessionId) {
      where = { id: "__none__" };
    } else {
      where = { cashierSessionId: params.sessionId, status: "PAID" };
    }
  } else if (params.scope === "TODAY") {
    const todayKey = jakartaDateKey(new Date());
    const { start, end } = jakartaDayRange(todayKey);
    where = {
      outletId: params.outletId,
      status: "PAID",
      paidAt: { gte: start, lte: end },
    };
  } else {
    where = {
      outletId: params.outletId,
      status: "PAID",
    };
  }

  const orders = await prisma.order.findMany({
    where,
    include: {
      table: { select: { name: true } },
      customer: { select: { name: true } },
      employee: { select: { name: true } },
      items: {
        include: {
          toppings: true,
        },
      },
      payment: true,
    },
    orderBy: [{ paidAt: "desc" }, { createdAt: "desc" }],
    take: 200,
  });

  const totalOrders = orders.length;
  const totalRevenue = orders.reduce((sum, o) => sum + o.totalAmount, 0);

  let cashRevenue = 0;
  let qrisRevenue = 0;
  let otherRevenue = 0;

  const hourMap = new Map<number, { count: number; total: number }>();

  for (const order of orders) {
    if (order.payment) {
      const method = order.payment.method.toUpperCase();
      if (method === "CASH") cashRevenue += order.totalAmount;
      else if (method === "QRIS" || method === "QRIS_STATIC") qrisRevenue += order.totalAmount;
      else otherRevenue += order.totalAmount;
    }

    const timeRef = order.paidAt ?? order.createdAt;
    const hourStr = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Jakarta",
      hour: "2-digit",
      hour12: false,
    }).format(new Date(timeRef));
    const hour = Number.parseInt(hourStr, 10) % 24;
    const existing = hourMap.get(hour) ?? { count: 0, total: 0 };
    hourMap.set(hour, {
      count: existing.count + 1,
      total: existing.total + order.totalAmount,
    });
  }

  const hourlyStats: { hour: number; count: number; total: number }[] = [];
  for (let h = 0; h < 24; h++) {
    const data = hourMap.get(h) ?? { count: 0, total: 0 };
    hourlyStats.push({ hour: h, ...data });
  }

  return {
    summary: {
      shiftId: session?.id ?? "",
      openedAt: session?.openedAt ?? new Date(),
      closedAt: session?.closedAt ?? null,
      initialCash: session?.initialCash ?? 0,
      closingCash: session?.closingCash ?? null,
      totalOrders,
      totalRevenue,
      cashRevenue,
      qrisRevenue,
      otherRevenue,
    } satisfies ShiftSummary,
    orders,
    hourlyStats,
  };
}

export async function getPaymentMethods(businessId: string) {
  return prisma.paymentMethod.findMany({
    where: { businessId, isEnabled: true },
    orderBy: { sortOrder: "asc" },
  });
}

// ─── PIN + Outlet Selector Actions ────────────────────────────

export async function submitPinAndGetRedirect(
  employeeId: string,
  pin: string
): Promise<{ ok: boolean; redirectTo?: string; error?: string }> {
  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, isActive: true },
    select: { role: { select: { permissions: true } } },
  });
  if (!employee) {
    return { ok: false, error: "Karyawan tidak aktif atau tidak ditemukan" };
  }
  if (!employee.role.permissions.includes("pos.access")) {
    return { ok: false, error: "Akun ini tidak memiliki akses POS" };
  }

  const result = await verifyPin(employeeId, pin);
  if (!result.ok) return { ok: false, error: result.error };

  const { setKasirEmployeeCookie, setKasirOutletCookie } = await import("@/lib/outlet-context");
  await setKasirEmployeeCookie(employeeId);

  const outlets = await getAssignedOutlets(employeeId);
  if (outlets.length === 1) {
    await setKasirOutletCookie(outlets[0].id);
    return { ok: true, redirectTo: "/pos" };
  }
  return { ok: true, redirectTo: "/outlet" };
}

export async function selectKasirOutlet(
  outletId: string
): Promise<{ ok: boolean; redirectTo?: string; error?: string }> {
  const { setKasirOutletCookie } = await import("@/lib/outlet-context");
  await setKasirOutletCookie(outletId);
  return { ok: true, redirectTo: "/pos" };
}

// ─── Receipt / Reprint ────────────────────────────────────────────────────

export async function getOrderForReceipt(orderId: string) {
  const { resolveKasirSessionContext } = await import("@/lib/kasir-context");
  const [session, kasirCtx] = await Promise.all([auth(), resolveKasirSessionContext()]);
  if (!session?.user?.id && !kasirCtx.employee) return null;

  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      items: {
        include: {
          toppings: true,
        },
      },
      promos: { include: { promo: { select: { id: true, name: true, type: true } } } },
      payment: true,
      employee: { select: { name: true } },
      outlet: {
        select: {
          name: true,
          address: true,
          phone: true,
          businessId: true,
        },
      },
      business: {
        select: {
          name: true,
          address: true,
          phone: true,
          logo: true,
          taxRate: true,
          serviceRate: true,
        },
      },
      table: { select: { name: true } },
    },
  });

  if (!order || !order.payment) return null;
  if (kasirCtx.employee && order.businessId !== kasirCtx.employee.businessId) return null;

  const settings = await prisma.businessSettings.findUnique({
    where: { businessId: order.businessId },
  });

  const formattedOrder = {
    id: order.id,
    orderNumber: order.orderNumber,
    tableId: order.tableId,
    tableName: order.table?.name,
    orderType: order.orderType,
    subtotal: order.subtotal,
    taxAmount: order.taxAmount,
    serviceAmount: order.serviceAmount,
    discountAmount: order.discountAmount,
    totalAmount: order.totalAmount,
    taxRate: order.business.taxRate,
    serviceRate: order.business.serviceRate,
    items: order.items.map((item) => ({
      id: item.id,
      name: item.name,
      variantName: item.variantName,
      price: item.price,
      quantity: item.quantity,
      subtotal: item.subtotal,
      notes: item.notes,
      toppings: item.toppings.map((t) => ({
        id: t.id,
        name: t.name,
        price: t.price,
      })),
    })),
    promos: order.promos.map((p) => ({
      id: p.id,
      discountAmount: p.discountAmount,
      promo: p.promo,
    })),
  };

  const payment = {
    id: order.payment.id,
    method: order.payment.method,
    totalAmount: order.payment.totalAmount,
    cashEntered: order.payment.cashEntered,
    changeAmount: order.payment.changeAmount,
    paidAt: order.payment.paidAt,
  };

  return {
    order: formattedOrder,
    payment,
    businessName: order.business.name,
    businessAddress: order.outlet?.address || order.business.address,
    businessPhone: order.outlet?.phone || order.business.phone,
    businessLogo: order.business.logo,
    kasirName: order.employee?.name ?? "Kasir",
    receiptSettings: settings
      ? {
          header1: settings.receiptHeader1,
          header2: settings.receiptHeader2,
          header3: settings.receiptHeader3,
          footer: settings.receiptFooter,
          showLogo: settings.receiptShowLogo,
          showAddress: settings.receiptShowAddress,
          showPhone: settings.receiptShowPhone,
          showKasir: settings.receiptShowKasir,
          thankYou: settings.receiptThankYou,
        }
      : undefined,
  };
}

// ─── Kasir Quick Customer & Daily Expenses ────────────────────────────────

export type PosExpenseItem = {
  id: string;
  outletId: string | null;
  outletName: string | null;
  employeeName: string | null;
  description: string;
  amount: number;
  receiptUrl: string | null;
  dateKey: string;
  expenseDateIso: string;
};

export async function searchKasirCustomers(businessId: string, query: string) {
  const { resolveKasirSessionContext } = await import("@/lib/kasir-context");
  const kasirCtx = await resolveKasirSessionContext();
  if (!kasirCtx.employee || kasirCtx.employee.businessId !== businessId) {
    return [];
  }

  const trimmed = query.trim();
  const customers = await prisma.customer.findMany({
    where: {
      businessId,
      isActive: true,
      deletedAt: null,
      ...(trimmed
        ? {
            OR: [
              { name: { contains: trimmed, mode: "insensitive" } },
              { phone: { contains: trimmed, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    orderBy: [{ updatedAt: "desc" }, { createdAt: "desc" }],
    take: 15,
    select: {
      id: true,
      name: true,
      phone: true,
    },
  });

  return customers;
}

export async function assignKasirCustomerToOrder(orderId: string, customerId: string | null) {
  const { resolveKasirSessionContext } = await import("@/lib/kasir-context");
  const kasirCtx = await resolveKasirSessionContext();
  if (!kasirCtx.employee) {
    return { ok: false, error: "Sesi kasir tidak valid" };
  }

  const order = await prisma.order.findFirst({
    where: { id: orderId, businessId: kasirCtx.employee.businessId },
    select: { id: true },
  });
  if (!order) return { ok: false, error: "Order tidak ditemukan" };

  if (customerId) {
    const customer = await prisma.customer.findFirst({
      where: {
        id: customerId,
        businessId: kasirCtx.employee.businessId,
        isActive: true,
        deletedAt: null,
      },
      select: { id: true },
    });
    if (!customer) return { ok: false, error: "Pelanggan tidak ditemukan" };
  }

  await prisma.order.update({
    where: { id: orderId },
    data: { customerId },
  });

  return { ok: true };
}

export async function createKasirCustomer(
  businessId: string,
  input: { name: string; phone?: string | null }
) {
  const { resolveKasirSessionContext } = await import("@/lib/kasir-context");
  const kasirCtx = await resolveKasirSessionContext();
  if (!kasirCtx.employee || kasirCtx.employee.businessId !== businessId) {
    return { error: "Sesi kasir tidak valid" };
  }

  const name = input.name.trim();
  if (name.length < 2) {
    return { error: "Nama pelanggan minimal 2 karakter" };
  }
  const phone = input.phone?.trim() || null;

  if (phone) {
    const duplicate = await prisma.customer.findFirst({
      where: { businessId, deletedAt: null, phone },
      select: { id: true },
    });
    if (duplicate) {
      return { error: "Nomor telepon pelanggan sudah terdaftar" };
    }
  }

  const customer = await prisma.customer.create({
    data: {
      businessId,
      name,
      phone,
      isActive: true,
    },
    select: {
      id: true,
      name: true,
      phone: true,
    },
  });

  return { customer };
}

export async function getKasirTodayExpenses(): Promise<{
  expenses: PosExpenseItem[];
  totalAmount: number;
  todayKey: string;
}> {
  const { resolveKasirSessionContext } = await import("@/lib/kasir-context");
  const { jakartaDateKey } = await import("@/lib/mobile-shift");
  const { jakartaDayRange, queryDailyExpenses } = await import("@/lib/expenses");

  const kasirCtx = await resolveKasirSessionContext();
  const todayKey = jakartaDateKey(new Date());
  if (!kasirCtx.employee || !kasirCtx.resolvedOutletId) {
    return { expenses: [], totalAmount: 0, todayKey };
  }

  const { start, end } = jakartaDayRange(todayKey);
  const { items } = await queryDailyExpenses({
    businessId: kasirCtx.employee.businessId,
    outletId: kasirCtx.resolvedOutletId,
    startDate: start,
    endDate: end,
    limit: 100,
  });

  const totalAmount = items.reduce((sum, item) => sum + item.amount, 0);

  return {
    todayKey,
    totalAmount,
    expenses: items.map((item) => ({
      id: item.id,
      outletId: item.outletId,
      outletName: item.outlet?.name ?? null,
      employeeName: item.employee?.name ?? item.createdBy?.name ?? null,
      description: item.description,
      amount: item.amount,
      receiptUrl: item.receiptUrl,
      dateKey: jakartaDateKey(item.expenseDate),
      expenseDateIso: item.expenseDate.toISOString(),
    })),
  };
}

export async function createKasirExpense(formData: FormData) {
  const { resolveKasirSessionContext } = await import("@/lib/kasir-context");
  const { parseCurrencyValue } = await import("@/lib/currency");
  const { dailyExpenseSchema } = await import("@/lib/validations");
  const { parseExpenseDateInput } = await import("@/lib/expenses");

  const kasirCtx = await resolveKasirSessionContext();
  if (!kasirCtx.employee || !kasirCtx.resolvedOutletId) {
    return { error: "Sesi kasir atau outlet tidak ditemukan" };
  }

  const parsedAmount = parseCurrencyValue(formData.get("amount"));
  const raw = {
    description: (formData.get("description") as string) ?? "",
    amount: parsedAmount ?? 0,
    outletId: kasirCtx.resolvedOutletId,
    receiptUrl: ((formData.get("receiptUrl") as string) || "").trim() || null,
    expenseDate: ((formData.get("expenseDate") as string) || "").trim() || undefined,
  };

  const parsed = dailyExpenseSchema.safeParse(raw);
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  await prisma.dailyExpense.create({
    data: {
      businessId: kasirCtx.employee.businessId,
      outletId: kasirCtx.resolvedOutletId,
      employeeId: kasirCtx.employee.id,
      createdById: kasirCtx.employee.userId ?? null,
      description: parsed.data.description,
      amount: parsed.data.amount,
      receiptUrl: parsed.data.receiptUrl || null,
      expenseDate: parseExpenseDateInput(parsed.data.expenseDate),
    },
  });

  return { success: true };
}

export async function deleteKasirExpense(id: string) {
  const { resolveKasirSessionContext } = await import("@/lib/kasir-context");
  const kasirCtx = await resolveKasirSessionContext();
  if (!kasirCtx.employee || !kasirCtx.resolvedOutletId) {
    return { error: "Sesi kasir tidak valid" };
  }

  const existing = await prisma.dailyExpense.findFirst({
    where: {
      id,
      businessId: kasirCtx.employee.businessId,
      outletId: kasirCtx.resolvedOutletId,
    },
    select: { id: true },
  });
  if (!existing) {
    return { error: "Data pengeluaran tidak ditemukan" };
  }

  await prisma.dailyExpense.delete({ where: { id } });
  return { success: true };
}
