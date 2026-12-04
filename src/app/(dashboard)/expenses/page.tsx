export const dynamic = "force-dynamic";

import { auth, getBusinessContext } from "@/lib/auth";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getActiveOutletId } from "@/lib/outlet-context";
import { jakartaDateKey } from "@/lib/mobile-shift";
import { jakartaDayRange, queryDailyExpenses } from "@/lib/expenses";
import { ExpensesClient } from "./expenses-client";

interface PageProps {
  searchParams: Promise<{
    start?: string;
    end?: string;
    start_date?: string;
    end_date?: string;
    outletId?: string;
    search?: string;
    scope?: string;
  }>;
}

export default async function ExpensesPage({ searchParams }: PageProps) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const ctx = await getBusinessContext(session.user.id);
  if (!ctx?.businessId) redirect("/dashboard");

  const params = await searchParams;
  const todayKey = jakartaDateKey(new Date());
  const scope = params.scope ?? (params.start_date || params.start || params.end_date || params.end ? "custom" : "today");

  let startStr = params.start_date ?? params.start ?? todayKey;
  let endStr = params.end_date ?? params.end ?? todayKey;

  if (scope === "today") {
    startStr = todayKey;
    endStr = todayKey;
  } else if (scope === "7d") {
    const startDt = new Date(Date.now() - 6 * 24 * 60 * 60 * 1000);
    startStr = jakartaDateKey(startDt);
    endStr = todayKey;
  } else if (scope === "30d") {
    const startDt = new Date(Date.now() - 29 * 24 * 60 * 60 * 1000);
    startStr = jakartaDateKey(startDt);
    endStr = todayKey;
  }

  const activeOutletId = await getActiveOutletId();
  const outletFilter = params.outletId ?? activeOutletId ?? "all";
  const search = params.search ?? "";

  const dateFilter =
    scope === "all"
      ? {}
      : (() => {
          const { start, end } = jakartaDayRange(startStr, endStr);
          return { startDate: start, endDate: end };
        })();

  const todayRange = jakartaDayRange(todayKey, todayKey);

  const [outlets, filteredResult, todayResult] = await Promise.all([
    prisma.outlet.findMany({
      where: { businessId: ctx.businessId, isActive: true },
      select: { id: true, name: true, isActive: true },
      orderBy: { createdAt: "asc" },
    }),
    queryDailyExpenses({
      businessId: ctx.businessId,
      outletId: outletFilter,
      ...dateFilter,
      search,
    }),
    queryDailyExpenses({
      businessId: ctx.businessId,
      outletId: outletFilter,
      startDate: todayRange.start,
      endDate: todayRange.end,
    }),
  ]);

  const serializedExpenses = filteredResult.items.map((item) => ({
    id: item.id,
    outletId: item.outletId,
    outletName: item.outlet?.name ?? null,
    employeeName: item.employee?.name ?? item.createdBy?.name ?? null,
    description: item.description,
    amount: item.amount,
    receiptUrl: item.receiptUrl,
    dateKey: jakartaDateKey(item.expenseDate),
    expenseDateIso: item.expenseDate.toISOString(),
  }));

  const todayTotalAmount = todayResult.items.reduce((sum, item) => sum + item.amount, 0);
  const todayTotalCount = todayResult.items.length;

  return (
    <ExpensesClient
      expenses={serializedExpenses}
      outlets={outlets}
      activeOutletId={activeOutletId}
      initialFilters={{
        scope,
        startStr,
        endStr,
        outletId: outletFilter,
        search,
        todayKey,
      }}
      todaySummary={{
        totalAmount: todayTotalAmount,
        totalCount: todayTotalCount,
      }}
    />
  );
}
