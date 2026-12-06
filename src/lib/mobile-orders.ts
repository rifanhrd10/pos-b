import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { resolvePreviewImageUrl } from "@/lib/image-url";
import { MobileApiError } from "@/lib/mobile-api";
import { type MobileAuthContext, requireOutlet } from "@/lib/mobile-auth";
import { getMobileOrderHistoryDetail } from "@/lib/mobile-history";
import { validateMobilePromo } from "@/lib/mobile-promo";
import { activeShift, jakartaDateKey } from "@/lib/mobile-shift";
import { createMidtransTransaction, createXenditInvoice } from "@/lib/payment-gateway";
import { prisma } from "@/lib/prisma";

const draftItemInputSchema = z.object({
  productId: z.string().min(1).max(200),
  variantId: z.string().min(1).max(200).nullable().optional(),
  variantSelections: z
    .array(
      z.object({
        groupId: z.string().min(1).max(200),
        optionId: z.string().min(1).max(200),
      })
    )
    .max(20)
    .optional(),
  toppingIds: z.array(z.string().min(1).max(200)).max(50).optional(),
  quantity: z.coerce.number().int().positive().max(10_000),
  notes: z.string().trim().max(300).nullable().optional(),
});

export const upsertDraftOrderSchema = z.object({
  orderId: z.string().min(1).max(200).optional(),
  outletId: z.string().min(1).max(200).optional(),
  tableId: z.string().min(1).max(200).nullable().optional(),
  orderType: z.enum(["DINE_IN", "TAKEAWAY"]).default("DINE_IN"),
  customerId: z.string().min(1).max(200).nullable().optional(),
  promoId: z.string().min(1).max(200).nullable().optional(),
  promoCode: z.string().trim().min(1).max(100).nullable().optional(),
  items: z.array(draftItemInputSchema).min(1, "Minimal 1 item pesanan").max(200),
});

export type UpsertDraftOrderInput = z.infer<typeof upsertDraftOrderSchema>;

async function generateMobileOrderNumber(
  tx: Prisma.TransactionClient,
  outletId: string,
  businessId: string
): Promise<string> {
  const dateStr = jakartaDateKey(new Date());
  const yyyymmdd = dateStr.replace(/-/g, "");

  let template = "TRX-{YYYYMMDD}-{SEQ}";
  const settings = await tx.businessSettings.findUnique({
    where: { businessId },
    select: { receiptNumberFormat: true },
  });
  if (settings?.receiptNumberFormat?.trim()) {
    template = settings.receiptNumberFormat.trim();
  }

  const withDate = template.replace(/\{YYYYMMDD\}/g, yyyymmdd);
  const seqToken = "{SEQ}";
  const seqIdx = withDate.indexOf(seqToken);
  const prefix = seqIdx >= 0 ? withDate.slice(0, seqIdx) : `${withDate}-`;
  const suffix = seqIdx >= 0 ? withDate.slice(seqIdx + seqToken.length) : "";

  const latestOrder = await tx.order.findFirst({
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
    lastSeq = Number.parseInt(rawMiddle, 10) || 0;
  }

  const seq = String(lastSeq + 1).padStart(4, "0");
  return `${prefix}${seq}${suffix}`;
}

async function decrementTrackedStock(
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
    include: { product: { select: { name: true } } },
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
      throw new MobileApiError(
        422,
        "INSUFFICIENT_STOCK",
        `Stok ${item.product.name} tidak cukup (tersisa ${currentQty})`
      );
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

export async function getMobileTableStatusesAndHolds(
  context: MobileAuthContext,
  outletId: string
) {
  requireOutlet(context, outletId);

  const [tables, draftOrders] = await Promise.all([
    prisma.table.findMany({
      where: { businessId: context.businessId, outletId, isActive: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    }),
    prisma.order.findMany({
      where: {
        businessId: context.businessId,
        outletId,
        status: { in: ["DRAFT", "ACTIVE"] },
      },
      include: {
        table: { select: { name: true } },
        customer: { select: { name: true } },
        employee: { select: { name: true } },
        items: { select: { quantity: true } },
        payment: { select: { id: true, status: true, method: true } },
      },
      orderBy: { updatedAt: "desc" },
    }),
  ]);

  const tableOrderMap = new Map<string, (typeof draftOrders)[number]>();
  for (const order of draftOrders) {
    if (order.tableId && !tableOrderMap.has(order.tableId)) {
      tableOrderMap.set(order.tableId, order);
    }
  }

  return {
    outletId,
    tables: tables.map((table) => {
      const order = tableOrderMap.get(table.id);
      const itemCount = order?.items.reduce((sum, i) => sum + i.quantity, 0) ?? 0;
      let status: "AVAILABLE" | "OCCUPIED" | "BILL_REQUESTED" = "AVAILABLE";
      if (order) {
        status = order.payment?.status === "PENDING" ? "BILL_REQUESTED" : "OCCUPIED";
      }
      return {
        id: table.id,
        name: table.name,
        capacity: table.capacity,
        sortOrder: table.sortOrder,
        status,
        orderId: order?.id ?? null,
        orderNumber: order?.orderNumber ?? null,
        itemCount,
        totalAmount: order ? Math.round(order.totalAmount) : 0,
        customerName: order?.customer?.name ?? null,
        updatedAt: (order?.updatedAt ?? table.updatedAt).getTime(),
      };
    }),
    heldOrders: draftOrders.map((order) => ({
      id: order.id,
      orderNumber: order.orderNumber,
      orderType: order.orderType,
      status: order.status,
      tableId: order.tableId,
      tableName: order.table?.name ?? null,
      customerName: order.customer?.name ?? null,
      kasirName: order.employee?.name ?? "-",
      itemCount: order.items.reduce((sum, i) => sum + i.quantity, 0),
      totalAmount: Math.round(order.totalAmount),
      hasPendingPayment: order.payment?.status === "PENDING",
      updatedAt: order.updatedAt.getTime(),
    })),
  };
}

export async function upsertMobileDraftOrder(
  context: MobileAuthContext,
  outletId: string,
  input: UpsertDraftOrderInput
) {
  requireOutlet(context, outletId);

  if (input.tableId && input.orderType !== "DINE_IN") {
    throw new MobileApiError(422, "INVALID_ORDER_TYPE", "Pesanan dengan meja harus bertipe DINE_IN");
  }

  if (input.tableId) {
    const table = await prisma.table.findFirst({
      where: { id: input.tableId, outletId, businessId: context.businessId, isActive: true },
      select: { id: true },
    });
    if (!table) {
      throw new MobileApiError(404, "TABLE_NOT_FOUND", "Meja tidak ditemukan pada outlet ini");
    }
  }

  if (input.customerId) {
    const customer = await prisma.customer.findFirst({
      where: {
        id: input.customerId,
        businessId: context.businessId,
        isActive: true,
        deletedAt: null,
      },
      select: { id: true },
    });
    if (!customer) {
      throw new MobileApiError(404, "CUSTOMER_NOT_FOUND", "Pelanggan tidak ditemukan");
    }
  }

  const productIds = [...new Set(input.items.map((item) => item.productId))];
  const products = await prisma.product.findMany({
    where: { businessId: context.businessId, id: { in: productIds }, isActive: true },
    select: {
      id: true,
      name: true,
      basePrice: true,
      trackStock: true,
      variants: { where: { isActive: true }, select: { id: true, name: true, priceAdjustment: true } },
      variantGroups: {
        include: {
          masterVariant: {
            include: {
              options: { where: { isActive: true }, select: { id: true, name: true, priceAdjustment: true } },
            },
          },
        },
      },
      toppings: { where: { isActive: true }, select: { id: true, name: true, price: true } },
    },
  });

  if (products.length !== productIds.length) {
    throw new MobileApiError(422, "PRODUCT_NOT_FOUND", "Satu atau lebih produk tidak ditemukan atau nonaktif");
  }
  const productsById = new Map(products.map((p) => [p.id, p]));

  // Aggregate requested qty per tracked product for stock check
  const qtyByProduct = new Map<string, number>();
  for (const item of input.items) {
    qtyByProduct.set(item.productId, (qtyByProduct.get(item.productId) ?? 0) + item.quantity);
  }

  for (const [productId, totalQty] of qtyByProduct.entries()) {
    const product = productsById.get(productId)!;
    if (!product.trackStock) continue;
    const stockAgg = await prisma.stock.aggregate({
      where: { outletId, productId },
      _sum: { quantity: true },
    });
    const available = stockAgg._sum.quantity ?? 0;
    if (totalQty > available) {
      throw new MobileApiError(
        422,
        "INSUFFICIENT_STOCK",
        available <= 0 ? `Stok ${product.name} habis` : `Stok ${product.name} hanya tersisa ${available}`
      );
    }
  }

  const resolvedItems = input.items.map((item) => {
    const product = productsById.get(item.productId)!;
    let variantName: string | null = null;
    let priceAdjustment = 0;
    let selectedVariantSnapshots: Array<{
      masterVariantId: string;
      masterVariantOptionId: string;
      groupName: string;
      optionName: string;
      priceAdjustment: number;
    }> = [];

    if (product.variantGroups.length > 0) {
      const selections = item.variantSelections ?? [];
      const selectionMap = new Map(selections.map((s) => [s.groupId, s.optionId]));
      const missingGroup = product.variantGroups.find(
        (g) => g.isRequired && !selectionMap.get(g.masterVariant.id)
      );
      if (missingGroup) {
        throw new MobileApiError(
          422,
          "VARIANT_REQUIRED",
          `Pilih varian ${missingGroup.masterVariant.name} untuk ${product.name}`
        );
      }

      selectedVariantSnapshots = product.variantGroups
        .map((group) => {
          const optionId = selectionMap.get(group.masterVariant.id);
          if (!optionId) return null;
          const option = group.masterVariant.options.find((o) => o.id === optionId);
          if (!option) return null;
          return {
            masterVariantId: group.masterVariant.id,
            masterVariantOptionId: option.id,
            groupName: group.masterVariant.name,
            optionName: option.name,
            priceAdjustment: option.priceAdjustment,
          };
        })
        .filter((s): s is NonNullable<typeof s> => Boolean(s));

      if (selectedVariantSnapshots.length !== selections.length) {
        throw new MobileApiError(422, "VARIANT_INVALID", `Pilihan varian tidak valid untuk ${product.name}`);
      }

      priceAdjustment = selectedVariantSnapshots.reduce((sum, s) => sum + s.priceAdjustment, 0);
      variantName =
        selectedVariantSnapshots.length > 0
          ? selectedVariantSnapshots.map((s) => `${s.groupName}: ${s.optionName}`).join(", ")
          : null;
    } else if (item.variantId) {
      const variant = product.variants.find((v) => v.id === item.variantId);
      if (!variant) {
        throw new MobileApiError(422, "VARIANT_NOT_FOUND", `Varian tidak valid untuk ${product.name}`);
      }
      variantName = variant.name;
      priceAdjustment = variant.priceAdjustment;
    }

    const toppingIds = [...new Set(item.toppingIds ?? [])];
    const toppings = toppingIds.map((tid) => {
      const found = product.toppings.find((t) => t.id === tid);
      if (!found) {
        throw new MobileApiError(422, "TOPPING_NOT_FOUND", `Topping tidak valid untuk ${product.name}`);
      }
      return found;
    });

    const toppingTotal = toppings.reduce((sum, t) => sum + t.price, 0);
    const unitPrice = product.basePrice + priceAdjustment + toppingTotal;
    const subtotal = unitPrice * item.quantity;

    return {
      productId: product.id,
      name: product.name,
      variantId: selectedVariantSnapshots.length > 0 ? null : item.variantId ?? null,
      variantName,
      price: unitPrice,
      quantity: item.quantity,
      subtotal,
      notes: item.notes ?? null,
      selectedVariantSnapshots,
      toppings,
    };
  });

  const subtotal = resolvedItems.reduce((sum, item) => sum + item.subtotal, 0);

  let validatedPromo: { promoId: string; discountAmount: number } | null = null;
  if (input.promoId || input.promoCode) {
    const res = await validateMobilePromo(context, {
      promoId: input.promoId ?? undefined,
      code: input.promoCode ?? undefined,
      subtotal,
      items: resolvedItems.map((i) => ({ productId: i.productId, quantity: i.quantity })),
    });
    validatedPromo = {
      promoId: res.promo.id,
      discountAmount: res.discountAmount,
    };
  }

  const [business, currentSession] = await Promise.all([
    prisma.business.findUnique({
      where: { id: context.businessId },
      select: { taxRate: true, serviceRate: true },
    }),
    activeShift(context),
  ]);

  const taxRate = business?.taxRate ?? 0;
  const serviceRate = business?.serviceRate ?? 0;
  const taxAmount = Math.round(subtotal * (taxRate / 100));
  const serviceAmount = Math.round(subtotal * (serviceRate / 100));
  const discountAmount = validatedPromo?.discountAmount ?? 0;
  const totalAmount = Math.max(0, subtotal + taxAmount + serviceAmount - discountAmount);

  // Check if updating an existing order or existing active order on table
  let targetOrderId = input.orderId ?? null;
  if (!targetOrderId && input.tableId) {
    const existingTableOrder = await prisma.order.findFirst({
      where: {
        businessId: context.businessId,
        outletId,
        tableId: input.tableId,
        status: { in: ["DRAFT", "ACTIVE"] },
      },
      select: { id: true },
    });
    if (existingTableOrder) targetOrderId = existingTableOrder.id;
  }

  const savedOrderId = await prisma.$transaction(async (tx) => {
    if (targetOrderId) {
      const existing = await tx.order.findFirst({
        where: { id: targetOrderId, businessId: context.businessId, outletId },
        include: { promos: true },
      });
      if (!existing) {
        throw new MobileApiError(404, "ORDER_NOT_FOUND", "Pesanan draft tidak ditemukan");
      }
      if (existing.status === "PAID") {
        throw new MobileApiError(409, "ORDER_ALREADY_PAID", "Pesanan sudah dibayar lunas");
      }

      for (const oldPromo of existing.promos) {
        await tx.promo.update({
          where: { id: oldPromo.promoId },
          data: { usageCount: { decrement: 1 } },
        });
      }
      await tx.orderPromo.deleteMany({ where: { orderId: existing.id } });
      await tx.orderItem.deleteMany({ where: { orderId: existing.id } });

      await tx.order.update({
        where: { id: existing.id },
        data: {
          tableId: input.tableId ?? null,
          orderType: input.orderType,
          customerId: input.customerId === undefined ? existing.customerId : input.customerId,
          subtotal,
          taxAmount,
          serviceAmount,
          discountAmount,
          totalAmount,
          items: {
            create: resolvedItems.map((item) => ({
              productId: item.productId,
              variantId: item.variantId,
              name: item.name,
              variantName: item.variantName,
              price: item.price,
              quantity: item.quantity,
              subtotal: item.subtotal,
              notes: item.notes,
              variants: {
                create: item.selectedVariantSnapshots.map((s) => ({
                  masterVariantId: s.masterVariantId,
                  masterVariantOptionId: s.masterVariantOptionId,
                  groupName: s.groupName,
                  optionName: s.optionName,
                  priceAdjustment: s.priceAdjustment,
                })),
              },
              toppings: {
                create: item.toppings.map((t) => ({
                  toppingId: t.id,
                  name: t.name,
                  price: t.price,
                })),
              },
            })),
          },
        },
      });

      if (validatedPromo) {
        await tx.orderPromo.create({
          data: {
            orderId: existing.id,
            promoId: validatedPromo.promoId,
            discountAmount: validatedPromo.discountAmount,
          },
        });
        await tx.promo.update({
          where: { id: validatedPromo.promoId },
          data: { usageCount: { increment: 1 } },
        });
      }

      return existing.id;
    }

    const orderNumber = await generateMobileOrderNumber(tx, outletId, context.businessId);
    const created = await tx.order.create({
      data: {
        businessId: context.businessId,
        outletId,
        employeeId: context.employeeId,
        cashierSessionId: currentSession?.outletId === outletId ? currentSession.id : null,
        tableId: input.tableId ?? null,
        customerId: input.customerId ?? null,
        orderNumber,
        orderType: input.orderType,
        status: "DRAFT",
        subtotal,
        taxAmount,
        serviceAmount,
        discountAmount,
        totalAmount,
        items: {
          create: resolvedItems.map((item) => ({
            productId: item.productId,
            variantId: item.variantId,
            name: item.name,
            variantName: item.variantName,
            price: item.price,
            quantity: item.quantity,
            subtotal: item.subtotal,
            notes: item.notes,
            variants: {
              create: item.selectedVariantSnapshots.map((s) => ({
                masterVariantId: s.masterVariantId,
                masterVariantOptionId: s.masterVariantOptionId,
                groupName: s.groupName,
                optionName: s.optionName,
                priceAdjustment: s.priceAdjustment,
              })),
            },
            toppings: {
              create: item.toppings.map((t) => ({
                toppingId: t.id,
                name: t.name,
                price: t.price,
              })),
            },
          })),
        },
      },
      select: { id: true },
    });

    if (validatedPromo) {
      await tx.orderPromo.create({
        data: {
          orderId: created.id,
          promoId: validatedPromo.promoId,
          discountAmount: validatedPromo.discountAmount,
        },
      });
      await tx.promo.update({
        where: { id: validatedPromo.promoId },
        data: { usageCount: { increment: 1 } },
      });
    }

    return created.id;
  });

  return getMobileOrderHistoryDetail(context, savedOrderId);
}

export async function cancelMobileDraftOrder(context: MobileAuthContext, orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { promos: true },
  });

  if (!order || order.businessId !== context.businessId) {
    throw new MobileApiError(404, "ORDER_NOT_FOUND", "Pesanan tidak ditemukan");
  }
  requireOutlet(context, order.outletId);

  if (order.status === "PAID") {
    throw new MobileApiError(409, "ORDER_ALREADY_PAID", "Pesanan yang sudah dibayar tidak dapat dibatalkan");
  }

  await prisma.$transaction(async (tx) => {
    for (const op of order.promos) {
      await tx.promo.update({
        where: { id: op.promoId },
        data: { usageCount: { decrement: 1 } },
      });
    }
    await tx.payment.deleteMany({
      where: { orderId: order.id, status: { not: "PAID" } },
    });
    await tx.orderPromo.deleteMany({ where: { orderId: order.id } });
    await tx.orderItem.deleteMany({ where: { orderId: order.id } });
    await tx.order.delete({ where: { id: order.id } });
  });

  return { ok: true, deletedOrderId: order.id };
}

export async function createMobileQrisCharge(
  context: MobileAuthContext,
  input: {
    orderId?: string;
    paymentMethodId?: string;
    referenceNo?: string;
    outletId: string;
    draftPayload?: UpsertDraftOrderInput;
  }
) {
  let orderId = input.orderId;
  if (!orderId) {
    if (!input.draftPayload) {
      throw new MobileApiError(422, "ORDER_OR_ITEMS_REQUIRED", "Isi orderId atau items pesanan");
    }
    const created = await upsertMobileDraftOrder(context, input.outletId, input.draftPayload);
    orderId = created.transaction.id;
  }

  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { payment: true },
  });
  if (!order || order.businessId !== context.businessId) {
    throw new MobileApiError(404, "ORDER_NOT_FOUND", "Order tidak ditemukan");
  }
  requireOutlet(context, order.outletId);
  if (order.status === "PAID" || order.payment?.status === "PAID") {
    throw new MobileApiError(409, "ORDER_ALREADY_PAID", "Order ini sudah dibayar lunas");
  }

  const paymentMethod = input.paymentMethodId
    ? await prisma.paymentMethod.findFirst({
        where: {
          id: input.paymentMethodId,
          businessId: context.businessId,
          isEnabled: true,
        },
      })
    : await prisma.paymentMethod.findFirst({
        where: {
          businessId: context.businessId,
          isEnabled: true,
          type: { in: ["QRIS_DYNAMIC", "QRIS_STATIC"] },
        },
        orderBy: [{ type: "desc" }, { sortOrder: "asc" }],
      });

  if (!paymentMethod) {
    throw new MobileApiError(
      422,
      "QRIS_NOT_CONFIGURED",
      "Metode pembayaran QRIS belum diaktifkan di pengaturan"
    );
  }

  const isDynamicGateway = Boolean(
    paymentMethod.apiKey && paymentMethod.provider && paymentMethod.provider !== "CUSTOM"
  );

  if (isDynamicGateway && paymentMethod.apiKey) {
    const gatewayResult =
      paymentMethod.provider === "MIDTRANS"
        ? await createMidtransTransaction({
            provider: "MIDTRANS",
            orderNumber: order.orderNumber,
            amount: order.totalAmount,
            customerName: "Pelanggan",
            customerEmail: "customer@bayaro.id",
            apiKey: paymentMethod.apiKey,
            apiSecret: paymentMethod.apiSecret ?? undefined,
            sandbox: paymentMethod.apiKey.startsWith("SB-"),
          })
        : await createXenditInvoice({
            provider: "XENDIT",
            orderNumber: order.orderNumber,
            amount: order.totalAmount,
            customerName: "Pelanggan",
            customerEmail: "customer@bayaro.id",
            apiKey: paymentMethod.apiKey,
            apiSecret: paymentMethod.apiSecret ?? undefined,
          });

    const payment = await prisma.payment.upsert({
      where: { orderId: order.id },
      update: {
        employeeId: context.employeeId,
        method: "QRIS",
        totalAmount: order.totalAmount,
        cashEntered: null,
        changeAmount: null,
        referenceNo: input.referenceNo ?? null,
        status: "PENDING",
        externalId: gatewayResult.externalId,
        qrUrl: gatewayResult.qrUrl,
      },
      create: {
        orderId: order.id,
        businessId: order.businessId,
        outletId: order.outletId,
        employeeId: context.employeeId,
        method: "QRIS",
        totalAmount: order.totalAmount,
        referenceNo: input.referenceNo ?? null,
        status: "PENDING",
        externalId: gatewayResult.externalId,
        qrUrl: gatewayResult.qrUrl,
      },
    });

    return {
      paymentId: payment.id,
      orderId: order.id,
      orderNumber: order.orderNumber,
      method: payment.method,
      provider: paymentMethod.provider,
      isDynamicGateway: true,
      status: payment.status,
      totalAmount: Math.round(payment.totalAmount),
      qrUrl: gatewayResult.qrUrl,
      externalId: gatewayResult.externalId,
    };
  }

  // Static QRIS (pending confirmation)
  const resolvedStaticQrUrl = resolvePreviewImageUrl(paymentMethod.qrisImage);
  const payment = await prisma.payment.upsert({
    where: { orderId: order.id },
    update: {
      employeeId: context.employeeId,
      method: paymentMethod.type,
      totalAmount: order.totalAmount,
      cashEntered: null,
      changeAmount: null,
      referenceNo: input.referenceNo ?? null,
      status: "PENDING",
      externalId: null,
      qrUrl: resolvedStaticQrUrl,
    },
    create: {
      orderId: order.id,
      businessId: order.businessId,
      outletId: order.outletId,
      employeeId: context.employeeId,
      method: paymentMethod.type,
      totalAmount: order.totalAmount,
      referenceNo: input.referenceNo ?? null,
      status: "PENDING",
      qrUrl: resolvedStaticQrUrl,
    },
  });

  return {
    paymentId: payment.id,
    orderId: order.id,
    orderNumber: order.orderNumber,
    method: payment.method,
    provider: paymentMethod.provider,
    isDynamicGateway: false,
    status: payment.status,
    totalAmount: Math.round(payment.totalAmount),
    qrUrl: payment.qrUrl,
    externalId: null,
  };
}

export async function getMobilePaymentStatus(context: MobileAuthContext, paymentId: string) {
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: { order: { select: { id: true, orderNumber: true, status: true } } },
  });
  if (!payment || payment.businessId !== context.businessId) {
    throw new MobileApiError(404, "PAYMENT_NOT_FOUND", "Data pembayaran tidak ditemukan");
  }
  requireOutlet(context, payment.outletId);

  return {
    paymentId: payment.id,
    orderId: payment.orderId,
    orderNumber: payment.order.orderNumber,
    orderStatus: payment.order.status,
    method: payment.method,
    status: payment.status,
    totalAmount: Math.round(payment.totalAmount),
    externalId: payment.externalId,
    qrUrl: payment.qrUrl,
    paidAt: payment.status === "PAID" ? payment.paidAt.getTime() : null,
  };
}

export async function confirmMobileQrisPayment(context: MobileAuthContext, paymentId: string) {
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: { order: { select: { id: true, customerId: true, status: true } } },
  });
  if (!payment || payment.businessId !== context.businessId) {
    throw new MobileApiError(404, "PAYMENT_NOT_FOUND", "Data pembayaran tidak ditemukan");
  }
  requireOutlet(context, payment.outletId);

  if (payment.status !== "PAID" || payment.order.status !== "PAID") {
    const paidAt = new Date();
    await prisma.$transaction(async (tx) => {
      await tx.payment.update({
        where: { id: payment.id },
        data: { status: "PAID", paidAt },
      });

      const paidOrder = await tx.order.update({
        where: { id: payment.orderId },
        data: { status: "PAID", paidAt },
        select: { id: true, orderNumber: true, outletId: true },
      });

      await decrementTrackedStock(
        tx,
        paidOrder.id,
        paidOrder.orderNumber,
        paidOrder.outletId,
        context.employeeId
      );
    });

    await syncCustomerOrderStats(payment.order.customerId);
  }

  return getMobileOrderHistoryDetail(context, payment.orderId);
}
