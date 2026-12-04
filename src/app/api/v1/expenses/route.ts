import type { NextRequest } from "next/server";
import { apiError, MobileApiError, noStoreJson } from "@/lib/mobile-api";
import { authenticateMobile } from "@/lib/mobile-auth";
import { jakartaDateKey, reportWindow } from "@/lib/mobile-shift";
import { prisma } from "@/lib/prisma";
import {
  jakartaDayRange,
  queryDailyExpenses,
  serializeExpenseForMobile,
} from "@/lib/expenses";
import {
  parseCreateExpenseRequest,
  resolveMobileOutletId,
} from "@/lib/mobile-expenses";

export async function GET(request: NextRequest) {
  try {
    const context = await authenticateMobile(request);
    const sp = request.nextUrl.searchParams;

    const outletId = resolveMobileOutletId(context, sp.get("outletId"));
    const search = sp.get("search") ?? undefined;
    const all = sp.get("all") === "true";
    const dateParam = sp.get("date");
    const startParam = sp.get("startDate");
    const endParam = sp.get("endDate");

    const limitRaw = Number(sp.get("limit") ?? 50);
    const offsetRaw = Number(sp.get("offset") ?? 0);
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.trunc(limitRaw), 1), 200) : 50;
    const offset = Number.isFinite(offsetRaw) ? Math.max(Math.trunc(offsetRaw), 0) : 0;

    let startDate: Date | undefined;
    let endDate: Date | undefined;

    if (!all) {
      if (startParam || endParam) {
        const startStr = startParam ?? endParam!;
        const endStr = endParam ?? startParam!;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(startStr) || !/^\d{4}-\d{2}-\d{2}$/.test(endStr)) {
          throw new MobileApiError(422, "INVALID_DATE", "Format tanggal harus YYYY-MM-DD");
        }
        const range = jakartaDayRange(startStr, endStr);
        startDate = range.start;
        endDate = range.end;
      } else {
        const targetDate = dateParam ?? jakartaDateKey(new Date());
        const window = reportWindow(targetDate);
        startDate = window.start;
        endDate = new Date(window.end.getTime() - 1);
      }
    }

    const [{ items, totalCount }, aggregate] = await Promise.all([
      queryDailyExpenses({
        businessId: context.businessId,
        outletId,
        startDate,
        endDate,
        search,
        limit,
        offset,
      }),
      queryDailyExpenses({
        businessId: context.businessId,
        outletId,
        startDate,
        endDate,
        search,
      }),
    ]);

    const totalAmount = aggregate.items.reduce((sum, item) => sum + item.amount, 0);
    const withReceiptCount = aggregate.items.filter((item) => Boolean(item.receiptUrl)).length;

    return noStoreJson({
      items: items.map(serializeExpenseForMobile),
      summary: {
        totalAmount,
        totalCount,
        withReceiptCount,
      },
      pagination: {
        limit,
        offset,
        totalCount,
      },
      filters: {
        outletId,
        all,
        date: !all && !startParam && !endParam ? (dateParam ?? jakartaDateKey(new Date())) : null,
        startDate: startParam ?? null,
        endDate: endParam ?? null,
        search: search ?? null,
      },
      serverTime: Date.now(),
    });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const context = await authenticateMobile(request);
    const data = await parseCreateExpenseRequest(request, context);

    const created = await prisma.dailyExpense.create({
      data: {
        businessId: context.businessId,
        outletId: data.outletId,
        employeeId: context.employeeId,
        createdById: context.userId,
        description: data.description,
        amount: data.amount,
        receiptUrl: data.receiptUrl,
        expenseDate: data.expenseDate,
      },
      include: {
        outlet: { select: { id: true, name: true } },
        employee: { select: { id: true, name: true } },
        createdBy: { select: { id: true, name: true } },
      },
    });

    return noStoreJson(
      {
        item: serializeExpenseForMobile(created),
        serverTime: Date.now(),
      },
      201,
    );
  } catch (error) {
    return apiError(error);
  }
}
