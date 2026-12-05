import type { Prisma } from "@prisma/client";
import { jakartaDayRange } from "@/lib/expenses";
import { MobileApiError } from "@/lib/mobile-api";
import type { MobileAuthContext } from "@/lib/mobile-auth";
import { activeShift, jakartaDateKey } from "@/lib/mobile-shift";
import { prisma } from "@/lib/prisma";

export type MobileHistoryScope = "SHIFT" | "TODAY" | "ALL";

const orderHistoryInclude = {
  outlet: { select: { id: true, name: true, address: true, phone: true } },
  table: { select: { id: true, name: true } },
  customer: { select: { id: true, name: true, phone: true } },
  employee: { select: { id: true, name: true } },
  items: {
    include: {
      toppings: true,
      variants: true,
    },
  },
  promos: {
    include: {
      promo: { select: { id: true, name: true, type: true } },
    },
  },
  payment: true,
} satisfies Prisma.OrderInclude;

type OrderHistoryRow = Prisma.OrderGetPayload<{
  include: typeof orderHistoryInclude;
}>;

function matchesPaymentMethod(methodRaw: string | null | undefined, filter: string): boolean {
  if (!filter || filter === "ALL") return true;
  const method = (methodRaw ?? "").toUpperCase();
  if (filter === "CASH") return method === "CASH";
  if (filter === "QRIS") return method === "QRIS" || method === "QRIS_STATIC";
  if (filter === "OTHER") {
    return Boolean(method) && method !== "CASH" && method !== "QRIS" && method !== "QRIS_STATIC";
  }
  return method === filter;
}

function buildEmptyHourlyStats() {
  return Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0, total: 0 }));
}

export function serializeOrderHistoryItem(
  order: OrderHistoryRow,
  rates?: { taxRate: number; serviceRate: number }
) {
  const paidTime = order.paidAt ?? order.payment?.paidAt ?? order.createdAt;
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    orderType: order.orderType,
    status: order.status,
    outletId: order.outletId,
    outletName: order.outlet.name,
    tableId: order.tableId,
    tableName: order.table?.name ?? null,
    employeeId: order.employeeId,
    kasirName: order.employee?.name ?? "-",
    cashierSessionId: order.cashierSessionId ?? null,
    customer: order.customer
      ? {
          id: order.customer.id,
          name: order.customer.name,
          phone: order.customer.phone,
        }
      : null,
    subtotal: Math.round(order.subtotal),
    taxAmount: Math.round(order.taxAmount),
    serviceAmount: Math.round(order.serviceAmount),
    discountAmount: Math.round(order.discountAmount),
    totalAmount: Math.round(order.totalAmount),
    taxRate: rates?.taxRate ?? 0,
    serviceRate: rates?.serviceRate ?? 0,
    paidAt: paidTime.getTime(),
    createdAt: order.createdAt.getTime(),
    itemCount: order.items.reduce((sum, item) => sum + item.quantity, 0),
    payment: order.payment
      ? {
          id: order.payment.id,
          method: order.payment.method,
          status: order.payment.status,
          totalAmount: Math.round(order.payment.totalAmount),
          cashEntered:
            order.payment.cashEntered != null ? Math.round(order.payment.cashEntered) : null,
          changeAmount:
            order.payment.changeAmount != null ? Math.round(order.payment.changeAmount) : null,
          referenceNo: order.payment.referenceNo ?? null,
          paidAt: order.payment.paidAt.getTime(),
        }
      : null,
    promos: order.promos.map((op) => ({
      id: op.id,
      promoId: op.promo.id,
      name: op.promo.name,
      type: op.promo.type,
      discountAmount: Math.round(op.discountAmount),
    })),
    items: order.items.map((item) => ({
      id: item.id,
      productId: item.productId,
      name: item.name,
      variantId: item.variantId,
      variantName: item.variantName,
      price: Math.round(item.price),
      quantity: item.quantity,
      subtotal: Math.round(item.subtotal),
      notes: item.notes,
      variants: item.variants.map((v) => ({
        groupName: v.groupName,
        optionName: v.optionName,
        priceAdjustment: Math.round(v.priceAdjustment),
      })),
      toppings: item.toppings.map((t) => ({
        id: t.toppingId,
        name: t.name,
        price: Math.round(t.price),
      })),
    })),
  };
}

export async function queryMobileOrderHistory(
  context: MobileAuthContext,
  params: {
    outletId: string;
    scope: MobileHistoryScope;
    sessionId?: string;
    method?: string;
    search?: string;
    date?: string;
    startDate?: string;
    endDate?: string;
    limit: number;
    offset: number;
  }
) {
  const methodFilter = (params.method ?? "ALL").trim().toUpperCase();
  const searchTerm = params.search?.trim() || undefined;

  let resolvedSessionId: string | null = null;
  let openedAt: number | null = null;

  const where: Prisma.OrderWhereInput = {
    businessId: context.businessId,
    outletId: params.outletId,
    status: "PAID",
  };

  if (params.scope === "SHIFT") {
    if (params.sessionId) {
      const session = await prisma.cashierSession.findFirst({
        where: {
          id: params.sessionId,
          businessId: context.businessId,
          outletId: params.outletId,
        },
        select: { id: true, openedAt: true },
      });
      if (!session) {
        throw new MobileApiError(404, "SHIFT_NOT_FOUND", "Sesi shift tidak ditemukan");
      }
      resolvedSessionId = session.id;
      openedAt = session.openedAt.getTime();
    } else {
      const current = await activeShift(context);
      if (current && current.outletId === params.outletId) {
        resolvedSessionId = current.id;
        openedAt = current.openedAt.getTime();
      }
    }

    if (!resolvedSessionId) {
      return {
        filters: {
          scope: params.scope,
          outletId: params.outletId,
          sessionId: null,
          method: methodFilter,
          date: params.date ?? null,
          startDate: params.startDate ?? null,
          endDate: params.endDate ?? null,
          search: searchTerm ?? null,
        },
        summary: {
          totalOrders: 0,
          totalRevenue: 0,
          cashRevenue: 0,
          qrisRevenue: 0,
          otherRevenue: 0,
          averageTransaction: 0,
          openedAt: null,
        },
        hourlyStats: buildEmptyHourlyStats(),
        pagination: {
          limit: params.limit,
          offset: params.offset,
          totalCount: 0,
          hasMore: false,
        },
        items: [],
      };
    }

    where.cashierSessionId = resolvedSessionId;
  } else if (params.scope === "TODAY" || params.date || params.startDate || params.endDate) {
    const startStr = params.date ?? params.startDate ?? params.endDate ?? jakartaDateKey(new Date());
    const endStr = params.date ?? params.endDate ?? params.startDate ?? jakartaDateKey(new Date());
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startStr) || !/^\d{4}-\d{2}-\d{2}$/.test(endStr)) {
      throw new MobileApiError(422, "INVALID_DATE", "Format tanggal harus YYYY-MM-DD");
    }
    const { start, end } = jakartaDayRange(startStr, endStr);
    where.OR = [
      { paidAt: { gte: start, lte: end } },
      { paidAt: null, createdAt: { gte: start, lte: end } },
    ];
  }

  if (searchTerm) {
    where.AND = [
      {
        OR: [
          { orderNumber: { contains: searchTerm, mode: "insensitive" } },
          { customer: { name: { contains: searchTerm, mode: "insensitive" } } },
          { employee: { name: { contains: searchTerm, mode: "insensitive" } } },
          { table: { name: { contains: searchTerm, mode: "insensitive" } } },
          { items: { some: { name: { contains: searchTerm, mode: "insensitive" } } } },
        ],
      },
    ];
  }

  const [business, matchingMeta] = await Promise.all([
    prisma.business.findUnique({
      where: { id: context.businessId },
      select: { taxRate: true, serviceRate: true },
    }),
    prisma.order.findMany({
      where,
      select: {
        id: true,
        totalAmount: true,
        paidAt: true,
        createdAt: true,
        payment: { select: { method: true } },
      },
      orderBy: [{ paidAt: "desc" }, { createdAt: "desc" }],
    }),
  ]);

  const filteredMeta = matchingMeta.filter((row) =>
    matchesPaymentMethod(row.payment?.method, methodFilter)
  );

  let cashRevenue = 0;
  let qrisRevenue = 0;
  let otherRevenue = 0;
  const hourMap = new Map<number, { count: number; total: number }>();

  for (const row of filteredMeta) {
    const method = (row.payment?.method ?? "").toUpperCase();
    if (method === "CASH") cashRevenue += row.totalAmount;
    else if (method === "QRIS" || method === "QRIS_STATIC") qrisRevenue += row.totalAmount;
    else otherRevenue += row.totalAmount;

    const timeRef = row.paidAt ?? row.createdAt;
    const hourStr = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Jakarta",
      hour: "2-digit",
      hour12: false,
    }).format(new Date(timeRef));
    const hour = Number.parseInt(hourStr, 10) % 24;
    const prev = hourMap.get(hour) ?? { count: 0, total: 0 };
    hourMap.set(hour, {
      count: prev.count + 1,
      total: prev.total + row.totalAmount,
    });
  }

  const totalRevenue = cashRevenue + qrisRevenue + otherRevenue;
  const totalCount = filteredMeta.length;
  const pagedIds = filteredMeta
    .slice(params.offset, params.offset + params.limit)
    .map((row) => row.id);

  const pagedOrders =
    pagedIds.length > 0
      ? await prisma.order.findMany({
          where: { id: { in: pagedIds } },
          include: orderHistoryInclude,
        })
      : [];

  const orderById = new Map(pagedOrders.map((row) => [row.id, row]));
  const orderedPage = pagedIds
    .map((id) => orderById.get(id))
    .filter((row): row is OrderHistoryRow => Boolean(row));

  const rates = {
    taxRate: business?.taxRate ?? 0,
    serviceRate: business?.serviceRate ?? 0,
  };

  return {
    filters: {
      scope: params.scope,
      outletId: params.outletId,
      sessionId: resolvedSessionId,
      method: methodFilter,
      date: params.date ?? (params.scope === "TODAY" && !params.startDate && !params.endDate ? jakartaDateKey(new Date()) : null),
      startDate: params.startDate ?? null,
      endDate: params.endDate ?? null,
      search: searchTerm ?? null,
    },
    summary: {
      totalOrders: totalCount,
      totalRevenue: Math.round(totalRevenue),
      cashRevenue: Math.round(cashRevenue),
      qrisRevenue: Math.round(qrisRevenue),
      otherRevenue: Math.round(otherRevenue),
      averageTransaction: totalCount > 0 ? Math.round(totalRevenue / totalCount) : 0,
      openedAt,
    },
    hourlyStats: Array.from({ length: 24 }, (_, hour) => {
      const entry = hourMap.get(hour) ?? { count: 0, total: 0 };
      return { hour, count: entry.count, total: Math.round(entry.total) };
    }),
    pagination: {
      limit: params.limit,
      offset: params.offset,
      totalCount,
      hasMore: params.offset + orderedPage.length < totalCount,
    },
    items: orderedPage.map((order) => serializeOrderHistoryItem(order, rates)),
  };
}

export async function getMobileOrderHistoryDetail(
  context: MobileAuthContext,
  orderId: string
) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: orderHistoryInclude,
  });

  if (!order || order.businessId !== context.businessId) {
    throw new MobileApiError(404, "ORDER_NOT_FOUND", "Transaksi tidak ditemukan");
  }
  if (!context.outletIds.includes(order.outletId)) {
    throw new MobileApiError(403, "OUTLET_ACCESS_DENIED", "Tidak memiliki akses ke transaksi outlet ini");
  }

  const [business, settings] = await Promise.all([
    prisma.business.findUnique({
      where: { id: order.businessId },
      select: {
        name: true,
        address: true,
        phone: true,
        logo: true,
        taxRate: true,
        serviceRate: true,
      },
    }),
    prisma.businessSettings.findUnique({
      where: { businessId: order.businessId },
      select: {
        receiptHeader1: true,
        receiptHeader2: true,
        receiptHeader3: true,
        receiptFooter: true,
        receiptShowLogo: true,
        receiptShowAddress: true,
        receiptShowPhone: true,
        receiptShowKasir: true,
        receiptThankYou: true,
      },
    }),
  ]);

  return {
    transaction: serializeOrderHistoryItem(order, {
      taxRate: business?.taxRate ?? 0,
      serviceRate: business?.serviceRate ?? 0,
    }),
    receipt: {
      businessName: business?.name ?? "",
      businessAddress: order.outlet.address || business?.address || null,
      businessPhone: order.outlet.phone || business?.phone || null,
      businessLogo: business?.logo ?? null,
      settings: settings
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
        : null,
    },
  };
}
