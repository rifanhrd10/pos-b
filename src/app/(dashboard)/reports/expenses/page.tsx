export const dynamic = "force-dynamic";

import { auth, getBusinessContext } from "@/lib/auth";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { jakartaDateKey } from "@/lib/mobile-shift";
import { getExpenseReportData, jakartaDayRange } from "@/lib/expenses";
import { PageHeader } from "@/components/layout/page-header";
import { ExportExcelButton } from "@/components/shared/export-excel-button";
import { ExpenseReportClient } from "./expense-report-client";
import { ExpenseReportFilters } from "./expense-report-filters";

interface PageProps {
  searchParams: Promise<{
    start?: string;
    end?: string;
    start_date?: string;
    end_date?: string;
    outletId?: string;
    search?: string;
  }>;
}

export default async function ExpenseReportPage({ searchParams }: PageProps) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const ctx = await getBusinessContext(session.user.id);
  if (!ctx?.businessId) redirect("/dashboard");

  const params = await searchParams;
  const endDefault = jakartaDateKey(new Date());
  const startDefault = jakartaDateKey(new Date(Date.now() - 29 * 24 * 60 * 60 * 1000));

  const startStr = params.start_date ?? params.start ?? startDefault;
  const endStr = params.end_date ?? params.end ?? endDefault;
  const outletId = params.outletId ?? "all";
  const search = params.search ?? "";

  const { start, end } = jakartaDayRange(startStr, endStr);

  const [report, outlets] = await Promise.all([
    getExpenseReportData({
      businessId: ctx.businessId,
      outletId,
      startDate: start,
      endDate: end,
      search,
    }),
    prisma.outlet.findMany({
      where: { businessId: ctx.businessId, isActive: true },
      select: { id: true, name: true },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  const serializedItems = report.items.map((item) => ({
    id: item.id,
    description: item.description,
    amount: item.amount,
    receiptUrl: item.receiptUrl,
    outletName: item.outlet?.name ?? "Pusat / Umum",
    employeeName: item.employee?.name ?? item.createdBy?.name ?? "-",
    dateKey: jakartaDateKey(item.expenseDate),
    expenseDateIso: item.expenseDate.toISOString(),
  }));

  const exportData = serializedItems.map((item) => ({
    tanggal: item.dateKey,
    keterangan: item.description,
    outlet: item.outletName,
    dicatatOleh: item.employeeName,
    nominal: item.amount,
    nota: item.receiptUrl ?? "-",
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Laporan Pengeluaran"
        description="Rekapitulasi dan rincian pengeluaran operasional berdasarkan periode"
        breadcrumb="Laporan / Pengeluaran"
        actions={
          <ExportExcelButton
            data={exportData}
            filename={`laporan-pengeluaran-${startStr}-${endStr}`}
            columns={[
              { key: "tanggal", label: "Tanggal" },
              { key: "keterangan", label: "Keterangan" },
              { key: "outlet", label: "Outlet" },
              { key: "dicatatOleh", label: "Dicatat Oleh" },
              { key: "nominal", label: "Nominal" },
              { key: "nota", label: "Nota" },
            ]}
          />
        }
      />

      <ExpenseReportFilters
        startStr={startStr}
        endStr={endStr}
        outletId={outletId}
        outlets={outlets}
      />

      <ExpenseReportClient
        summary={report.summary}
        dailyBreakdown={report.dailyBreakdown}
        byOutlet={report.byOutlet}
        items={serializedItems}
      />
    </div>
  );
}
