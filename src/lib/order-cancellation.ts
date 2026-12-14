import { prisma } from "@/lib/prisma";

export class OrderCancellationError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string
  ) {
    super(message);
  }
}

export interface CancelOrderParams {
  orderId: string;
  businessId: string;
  reason: string;
  actorUserId?: string | null;
  actorEmployeeId?: string | null;
  actorName: string;
  allowedOutletIds?: string[] | null;
  source: "ADMIN_WEB" | "MOBILE_API" | "POS_WEB";
}

export async function cancelTransactionOrder(params: CancelOrderParams) {
  const trimmedReason = params.reason.trim().slice(0, 300);
  if (trimmedReason.length < 3) {
    throw new OrderCancellationError(
      422,
      "REASON_REQUIRED",
      "Alasan pembatalan wajib diisi minimal 3 karakter"
    );
  }

  const order = await prisma.order.findUnique({
    where: { id: params.orderId },
    include: {
      items: {
        include: {
          product: { select: { id: true, name: true, trackStock: true } },
        },
      },
      payment: true,
      promos: {
        include: {
          promo: { select: { id: true, usageCount: true } },
        },
      },
      cashierSession: true,
    },
  });

  if (!order || order.businessId !== params.businessId) {
    throw new OrderCancellationError(404, "ORDER_NOT_FOUND", "Transaksi tidak ditemukan");
  }

  if (
    params.allowedOutletIds &&
    params.allowedOutletIds.length > 0 &&
    !params.allowedOutletIds.includes(order.outletId)
  ) {
    throw new OrderCancellationError(
      403,
      "OUTLET_ACCESS_DENIED",
      "Anda tidak memiliki akses ke outlet transaksi ini"
    );
  }

  if (order.status === "VOID" || order.status === "CANCELLED") {
    throw new OrderCancellationError(
      409,
      "ORDER_ALREADY_VOID",
      "Transaksi ini sudah dibatalkan sebelumnya"
    );
  }

  const wasPaid = order.status === "PAID";
  const voidRef = `VOID:${order.orderNumber}`;
  const actorId = params.actorEmployeeId ?? params.actorUserId ?? "system";
  let restoredStockCount = 0;

  await prisma.$transaction(async (tx) => {
    await tx.order.update({
      where: { id: order.id },
      data: {
        status: "VOID",
        voidReason: trimmedReason,
      },
    });

    if (order.payment && order.payment.status !== "FAILED") {
      await tx.payment.update({
        where: { id: order.payment.id },
        data: { status: "FAILED" },
      });
    }

    // Restore stock for PAID orders (idempotent via VOID:<orderNumber> reference)
    if (wasPaid) {
      const alreadyRestored = await tx.stockMovement.findFirst({
        where: { reference: voidRef, stock: { outletId: order.outletId } },
        select: { id: true },
      });

      if (!alreadyRestored) {
        for (const item of order.items) {
          if (!item.product.trackStock) continue;
          let stock = await tx.stock.findFirst({
            where: {
              outletId: order.outletId,
              productId: item.productId,
              variantId: item.variantId ?? null,
            },
          });
          if (!stock && item.variantId) {
            stock = await tx.stock.findFirst({
              where: {
                outletId: order.outletId,
                productId: item.productId,
                variantId: null,
              },
            });
          }
          if (!stock) continue;

          const stockBefore = stock.quantity;
          const stockAfter = stockBefore + item.quantity;
          await tx.stock.update({
            where: { id: stock.id },
            data: { quantity: stockAfter },
          });

          await tx.stockMovement.create({
            data: {
              stockId: stock.id,
              type: "IN",
              quantity: item.quantity,
              stockBefore,
              stockAfter,
              reference: voidRef,
              note: `Pengembalian stok pembatalan #${order.orderNumber}`,
              createdBy: actorId,
            },
          });
          restoredStockCount += item.quantity;
        }
      }
    }

    // Restore promo usage count safely
    for (const op of order.promos) {
      const nextCount = Math.max(0, op.promo.usageCount - 1);
      await tx.promo.update({
        where: { id: op.promoId },
        data: { usageCount: nextCount },
      });
    }

    // Recalculate closed shift expectedCash & difference if a CASH order in that shift was voided
    if (
      wasPaid &&
      order.cashierSession &&
      !order.cashierSession.isOpen &&
      order.payment?.method.toUpperCase() === "CASH"
    ) {
      const remainingCashOrders = await tx.order.findMany({
        where: {
          cashierSessionId: order.cashierSession.id,
          status: "PAID",
          payment: { method: "CASH" },
        },
        select: { totalAmount: true },
      });
      const cashSales = remainingCashOrders.reduce((sum, o) => sum + o.totalAmount, 0);
      const expectedCash = order.cashierSession.initialCash + cashSales;
      const closingCash = order.cashierSession.closingCash ?? expectedCash;
      await tx.cashierSession.update({
        where: { id: order.cashierSession.id },
        data: {
          expectedCash,
          difference: closingCash - expectedCash,
        },
      });
    }

    await tx.activityLog.create({
      data: {
        action: "VOID_ORDER",
        businessId: order.businessId,
        userId: params.actorUserId ?? null,
        userName: params.actorName,
        entityType: "ORDER",
        entityId: order.id,
        details: {
          orderNumber: order.orderNumber,
          reason: trimmedReason,
          previousStatus: order.status,
          totalAmount: Math.round(order.totalAmount),
          paymentMethod: order.payment?.method ?? null,
          restoredStockQty: restoredStockCount,
          source: params.source,
        },
      },
    });
  });

  // Recalculate customer lifetime stats if attached
  if (order.customerId) {
    const remainingPaid = await prisma.order.findMany({
      where: { customerId: order.customerId, status: "PAID" },
      select: { totalAmount: true, createdAt: true },
      orderBy: { createdAt: "desc" },
    });
    await prisma.customer.update({
      where: { id: order.customerId },
      data: {
        totalVisits: remainingPaid.length,
        totalSpent: remainingPaid.reduce((sum, o) => sum + o.totalAmount, 0),
        lastVisit: remainingPaid[0]?.createdAt ?? null,
      },
    });
  }

  return {
    id: order.id,
    orderNumber: order.orderNumber,
    status: "VOID" as const,
    voidReason: trimmedReason,
    restoredStockQty: restoredStockCount,
    totalAmount: Math.round(order.totalAmount),
  };
}
