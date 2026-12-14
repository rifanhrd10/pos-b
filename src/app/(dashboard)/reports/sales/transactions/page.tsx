import { auth, getBusinessContext } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getSalesTransactionsReport } from "@/actions/reports";
import { PageHeader } from "@/components/layout/page-header";
import { DateRangePicker } from "@/components/shared/date-range-picker";
import { Button } from "@/components/ui/button";
import { formatDate, formatDateYYYYMMDD } from "@/lib/format";
import { BarChart2 } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { TransactionsClient } from "./transactions-client";

export const dynamic = "force-dynamic";

interface PageProps {
  searchParams: Promise<{
    start?: string;
    end?: string;
    start_date?: string;
    end_date?: string;
    outletId?: string;
    method?: string;
    cashierId?: string;
    status?: string;
    search?: string;
    page?: string;
  }>;
}

export default async function SalesTransactionsPage({ searchParams }: PageProps) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const ctx = await getBusinessContext(session.user.id);
  if (!ctx) redirect("/dashboard");

  const params = await searchParams;
  const now = new Date();
  const defaultEnd = formatDateYYYYMMDD(now);
  const defaultStart = params.start_date ?? params.start ?? defaultEnd;
  const startStr = params.start_date ?? params.start ?? defaultStart;
  const endStr = params.end_date ?? params.end ?? defaultEnd;
  const startDate = new Date(startStr);
  startDate.setHours(0, 0, 0, 0);
  const endDate = new Date(endStr);
  endDate.setHours(23, 59, 59, 999);

  const statusParam = (params.status ?? "ALL").toUpperCase();
  const statusFilter: "ALL" | "PAID" | "VOID" =
    statusParam === "PAID" || statusParam === "VOID" ? statusParam : "ALL";

  // Check current user permissions & assigned outlets
  const [employee, allOutlets, cashiers] = await Promise.all([
    prisma.employee.findFirst({
      where: { userId: session.user.id, businessId: ctx.businessId, isActive: true },
      include: {
        role: { select: { name: true, permissions: true } },
        outlets: {
          where: { outlet: { isActive: true } },
          select: { outletId: true },
        },
      },
    }),
    prisma.outlet.findMany({
      where: { businessId: ctx.businessId, isActive: true },
      select: { id: true, name: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.employee.findMany({
      where: { businessId: ctx.businessId, isActive: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);

  const roleName = employee?.role?.name?.toLowerCase() ?? "";
  const isOwner = ctx.isBusinessOwner || roleName === "owner";
  const permissions = (employee?.role?.permissions as string[]) ?? [];
  const canVoid = isOwner || roleName === "admin" || permissions.includes("pos.void");

  const assignedOutletIds = (employee?.outlets ?? []).map((row) => row.outletId);
  const outlets =
    !isOwner && assignedOutletIds.length > 0
      ? allOutlets.filter((o) => assignedOutletIds.includes(o.id))
      : allOutlets;
  const allowedOutletIds =
    !isOwner && assignedOutletIds.length > 0 ? assignedOutletIds : undefined;
  const selectedOutletId =
    outlets.length === 1
      ? outlets[0].id
      : params.outletId && outlets.some((o) => o.id === params.outletId)
        ? params.outletId
        : undefined;

  const report = await getSalesTransactionsReport(ctx.businessId, startDate, endDate, {
    outletId: selectedOutletId,
    allowedOutletIds,
    method: params.method,
    cashierId: params.cashierId,
    status: statusFilter,
    search: params.search,
    page: params.page ? Number(params.page) : 1,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Riwayat Transaksi"
        description={`Kelola & batalkan transaksi Web POS maupun Aplikasi Android (${formatDate(startDate)} - ${formatDate(endDate)})`}
        breadcrumb="POS Kasir / Riwayat Transaksi"
        actions={
          <Link
            href={`/reports/sales?start_date=${startStr}&end_date=${endStr}${selectedOutletId ? `&outletId=${selectedOutletId}` : ""}${params.method ? `&method=${params.method}` : ""}`}
          >
            <Button variant="outline">
              <BarChart2 className="mr-2 h-4 w-4" />
              Laporan Penjualan
            </Button>
          </Link>
        }
      />

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-3">
        <DateRangePicker startDate={startStr} endDate={endStr} />
        <form method="GET" className="flex flex-wrap items-center gap-2.5">
          <input type="hidden" name="start_date" value={startStr} />
          <input type="hidden" name="end_date" value={endStr} />
          {statusFilter !== "ALL" && (
            <input type="hidden" name="status" value={statusFilter} />
          )}
          {outlets.length > 1 && (
            <select
              name="outletId"
              defaultValue={selectedOutletId ?? ""}
              className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700"
            >
              <option value="">Semua Outlet</option>
              {outlets.map((outlet) => (
                <option key={outlet.id} value={outlet.id}>
                  {outlet.name}
                </option>
              ))}
            </select>
          )}
          <select
            name="method"
            defaultValue={params.method ?? ""}
            className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700"
          >
            <option value="">Semua Pembayaran</option>
            <option value="CASH">Tunai</option>
            <option value="QRIS">QRIS</option>
            <option value="BANK_TRANSFER">Transfer Bank</option>
          </select>
          <select
            name="cashierId"
            defaultValue={params.cashierId ?? ""}
            className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700"
          >
            <option value="">Semua Kasir</option>
            {cashiers.map((cashier) => (
              <option key={cashier.id} value={cashier.id}>
                {cashier.name}
              </option>
            ))}
          </select>
          <input
            name="search"
            defaultValue={params.search ?? ""}
            placeholder="Cari no order / pelanggan / kasir..."
            className="h-10 w-56 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-indigo-400"
          />
          <button
            type="submit"
            className="h-10 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-indigo-700 cursor-pointer"
          >
            Filter
          </button>
        </form>
      </div>

      <TransactionsClient
        orders={report.orders}
        summary={report.summary}
        total={report.total}
        page={report.page}
        pageSize={report.pageSize}
        canVoid={canVoid}
        currentStatus={statusFilter}
        buildUrl={{
          start_date: startStr,
          end_date: endStr,
          outletId: selectedOutletId,
          method: params.method,
          cashierId: params.cashierId,
          search: params.search,
        }}
      />
    </div>
  );
}
