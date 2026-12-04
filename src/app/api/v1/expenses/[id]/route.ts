import type { NextRequest } from "next/server";
import { apiError, MobileApiError, noStoreJson } from "@/lib/mobile-api";
import { authenticateMobile, requireOutlet } from "@/lib/mobile-auth";
import { prisma } from "@/lib/prisma";
import { serializeExpenseForMobile } from "@/lib/expenses";
import { parseUpdateExpenseRequest } from "@/lib/mobile-expenses";

type RouteContext = {
  params: Promise<{ id: string }>;
};

async function findAuthorizedExpense(id: string, businessId: string, outletIds: string[]) {
  const item = await prisma.dailyExpense.findFirst({
    where: { id, businessId },
    include: {
      outlet: { select: { id: true, name: true } },
      employee: { select: { id: true, name: true } },
      createdBy: { select: { id: true, name: true } },
    },
  });

  if (!item) {
    throw new MobileApiError(404, "EXPENSE_NOT_FOUND", "Data pengeluaran tidak ditemukan");
  }

  if (item.outletId && !outletIds.includes(item.outletId)) {
    throw new MobileApiError(403, "OUTLET_ACCESS_DENIED", "Kasir tidak memiliki akses ke pengeluaran outlet ini");
  }

  return item;
}

export async function GET(request: NextRequest, routeContext: RouteContext) {
  try {
    const context = await authenticateMobile(request);
    const { id } = await routeContext.params;
    const item = await findAuthorizedExpense(id, context.businessId, context.outletIds);

    return noStoreJson({
      item: serializeExpenseForMobile(item),
      serverTime: Date.now(),
    });
  } catch (error) {
    return apiError(error);
  }
}

async function handleUpdate(request: NextRequest, routeContext: RouteContext) {
  try {
    const context = await authenticateMobile(request);
    const { id } = await routeContext.params;
    await findAuthorizedExpense(id, context.businessId, context.outletIds);

    const updateData = await parseUpdateExpenseRequest(request, context);
    if (updateData.outletId) {
      requireOutlet(context, updateData.outletId);
    }

    const updated = await prisma.dailyExpense.update({
      where: { id },
      data: updateData,
      include: {
        outlet: { select: { id: true, name: true } },
        employee: { select: { id: true, name: true } },
        createdBy: { select: { id: true, name: true } },
      },
    });

    return noStoreJson({
      item: serializeExpenseForMobile(updated),
      serverTime: Date.now(),
    });
  } catch (error) {
    return apiError(error);
  }
}

export async function PATCH(request: NextRequest, routeContext: RouteContext) {
  return handleUpdate(request, routeContext);
}

export async function PUT(request: NextRequest, routeContext: RouteContext) {
  return handleUpdate(request, routeContext);
}

export async function DELETE(request: NextRequest, routeContext: RouteContext) {
  try {
    const context = await authenticateMobile(request);
    const { id } = await routeContext.params;
    await findAuthorizedExpense(id, context.businessId, context.outletIds);

    await prisma.dailyExpense.delete({ where: { id } });

    return noStoreJson({
      success: true,
      deletedId: id,
      serverTime: Date.now(),
    });
  } catch (error) {
    return apiError(error);
  }
}
