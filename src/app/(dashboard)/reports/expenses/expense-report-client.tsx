"use client";

import { useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Award,
  BarChart2,
  Building2,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  FileImage,
  Receipt,
  Search,
  TrendingDown,
} from "lucide-react";
import {
  Bar,
  BarChart as RechartsBarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { EmptyState } from "@/components/shared/empty-state";
import { KpiCard } from "@/components/shared/kpi-card";
import {
  ReceiptPreviewModal,
  type ReceiptPreviewTarget,
} from "@/components/shared/receipt-preview-modal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDate, formatRp } from "@/lib/format";

type Props = {
  summary: {
    totalAmount: number;
    totalCount: number;
    withReceiptCount: number;
    withoutReceiptCount: number;
    activeDays: number;
    averagePerDay: number;
    averagePerItem: number;
    highestAmount: number;
    highestDescription: string | null;
  };
  dailyBreakdown: Array<{
    date: string;
    totalAmount: number;
    count: number;
  }>;
  byOutlet: Array<{
    outletId: string;
    outletName: string;
    totalAmount: number;
    count: number;
  }>;
  items: Array<{
    id: string;
    description: string;
    amount: number;
    receiptUrl: string | null;
    outletName: string;
    employeeName: string;
    dateKey: string;
    expenseDateIso: string;
  }>;
};

type SortKey = "date" | "description" | "outlet" | "employee" | "amount";

function formatShortAxisDate(dateStr: string) {
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
  }).format(new Date(dateStr));
}

function formatCompactRp(value: number) {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}jt`;
  if (value >= 1_000) return `${Math.round(value / 1_000)}rb`;
  return String(value);
}

export function ExpenseReportClient({
  summary,
  dailyBreakdown,
  byOutlet,
  items,
}: Props) {
  const [previewTarget, setPreviewTarget] = useState<ReceiptPreviewTarget | null>(null);
  const [tableSearch, setTableSearch] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("date");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const pageSize = 10;

  const chartData = useMemo(
    () =>
      dailyBreakdown.slice(-14).map((row) => ({
        dateLabel: formatShortAxisDate(row.date),
        fullDate: formatDate(row.date),
        totalAmount: row.totalAmount,
        count: row.count,
      })),
    [dailyBreakdown],
  );

  const filteredItems = useMemo(() => {
    const query = tableSearch.trim().toLowerCase();
    const matched = items.filter((item) => {
      if (!query) return true;
      return (
        item.description.toLowerCase().includes(query) ||
        item.outletName.toLowerCase().includes(query) ||
        item.employeeName.toLowerCase().includes(query)
      );
    });

    return [...matched].sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case "date":
          cmp = a.expenseDateIso.localeCompare(b.expenseDateIso);
          break;
        case "description":
          cmp = a.description.localeCompare(b.description, "id");
          break;
        case "outlet":
          cmp = a.outletName.localeCompare(b.outletName, "id");
          break;
        case "employee":
          cmp = a.employeeName.localeCompare(b.employeeName, "id");
          break;
        case "amount":
          cmp = a.amount - b.amount;
          break;
      }
      return sortDir === "asc" ? cmp : -cmp;
    });
  }, [items, tableSearch, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const visibleItems = filteredItems.slice(
    (safePage - 1) * pageSize,
    safePage * pageSize,
  );
  const firstItem =
    filteredItems.length === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const lastItem = Math.min(safePage * pageSize, filteredItems.length);

  function toggleSort(nextKey: SortKey) {
    if (sortKey === nextKey) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(nextKey);
      setSortDir(nextKey === "date" || nextKey === "amount" ? "desc" : "asc");
    }
    setPage(1);
  }

  function renderSortIcon(key: SortKey) {
    if (sortKey !== key) {
      return <ArrowUpDown className="h-3.5 w-3.5 text-slate-400" />;
    }
    return sortDir === "asc" ? (
      <ArrowUp className="h-3.5 w-3.5 text-indigo-600" />
    ) : (
      <ArrowDown className="h-3.5 w-3.5 text-indigo-600" />
    );
  }

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Total Pengeluaran"
          value={formatRp(summary.totalAmount)}
          icon={<TrendingDown className="h-5 w-5" />}
          color="orange"
        />
        <KpiCard
          label="Jumlah Catatan"
          value={`${summary.totalCount} transaksi`}
          icon={<Receipt className="h-5 w-5" />}
          color="blue"
        />
        <KpiCard
          label="Rata-rata / Hari Aktif"
          value={formatRp(summary.averagePerDay)}
          icon={<CalendarDays className="h-5 w-5" />}
          color="purple"
        />
        <KpiCard
          label="Kelengkapan Nota"
          value={`${summary.withReceiptCount} / ${summary.totalCount}`}
          icon={<FileImage className="h-5 w-5" />}
          color="green"
        />
      </div>

      {items.length === 0 ? (
        <EmptyState
          title="Tidak ada data pengeluaran pada periode ini"
          description="Ubah rentang tanggal atau filter outlet untuk melihat laporan pengeluaran."
        />
      ) : (
        <>
          {/* Chart & Outlet Breakdown */}
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="rounded-[24px] border border-slate-200 bg-white p-6 shadow-soft lg:col-span-2">
              <div className="mb-5 flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Grafik Pengeluaran Harian
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Tren nominal pengeluaran per hari (maks. 14 hari aktif terakhir)
                  </p>
                </div>
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                  <BarChart2 className="h-4 w-4" />
                </div>
              </div>

              <div className="h-[260px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <RechartsBarChart
                    data={chartData}
                    margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke="#f1f5f9"
                    />
                    <XAxis
                      dataKey="dateLabel"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fill: "#64748b", fontSize: 12 }}
                      dy={6}
                    />
                    <YAxis
                      axisLine={false}
                      tickLine={false}
                      tick={{ fill: "#94a3b8", fontSize: 12 }}
                      tickFormatter={formatCompactRp}
                      width={52}
                    />
                    <Tooltip
                      cursor={{ fill: "#f8fafc" }}
                      contentStyle={{
                        backgroundColor: "#ffffff",
                        border: "1px solid #e2e8f0",
                        borderRadius: "12px",
                        boxShadow: "0 10px 25px -5px rgba(15, 23, 42, 0.08)",
                        padding: "10px 14px",
                      }}
                      labelFormatter={(_label, payload) =>
                        payload?.[0]?.payload?.fullDate ?? ""
                      }
                      formatter={(value) => [
                        formatRp(Number(value ?? 0)),
                        "Total Pengeluaran",
                      ]}
                    />
                    <Bar
                      dataKey="totalAmount"
                      fill="#4f46e5"
                      radius={[8, 8, 0, 0]}
                      maxBarSize={44}
                    />
                  </RechartsBarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="flex flex-col justify-between gap-4 rounded-[24px] border border-slate-200 bg-white p-6 shadow-soft">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      Ringkasan per Outlet
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Distribusi pengeluaran periode ini
                    </p>
                  </div>
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
                    <Building2 className="h-4 w-4" />
                  </div>
                </div>

                <div className="mt-4 space-y-3">
                  {byOutlet.map((row) => {
                    const pct =
                      summary.totalAmount > 0
                        ? Math.round((row.totalAmount / summary.totalAmount) * 100)
                        : 0;
                    return (
                      <div
                        key={row.outletId}
                        className="rounded-2xl border border-slate-100 bg-slate-50/80 p-3.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-sm">
                          <span className="truncate font-semibold text-slate-800">
                            {row.outletName}
                          </span>
                          <span className="shrink-0 font-bold text-slate-900">
                            {formatRp(row.totalAmount)}
                          </span>
                        </div>
                        <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-200/80">
                          <div
                            className="h-full rounded-full bg-indigo-600 transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
                          <span>{row.count} catatan</span>
                          <span className="font-semibold text-indigo-600">
                            {pct}%
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {summary.highestDescription ? (
                <div className="flex items-start gap-3 rounded-2xl border border-amber-200/80 bg-amber-50/70 p-4">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
                    <Award className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-800">
                      Pengeluaran Terbesar
                    </p>
                    <p className="mt-0.5 truncate text-sm font-semibold text-slate-900">
                      {summary.highestDescription}
                    </p>
                    <p className="mt-0.5 text-sm font-bold text-amber-900">
                      {formatRp(summary.highestAmount)}
                    </p>
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          {/* Daily Breakdown Table */}
          <div className="overflow-hidden rounded-[24px] border border-slate-200 bg-white shadow-soft">
            <div className="border-b border-slate-100 px-6 py-4">
              <h2 className="text-base font-semibold text-slate-900">
                Rekap Harian
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-100 bg-slate-50/50">
                  <tr>
                    <th className="whitespace-nowrap px-6 py-3 font-semibold text-slate-600">
                      Tanggal
                    </th>
                    <th className="whitespace-nowrap px-6 py-3 text-right font-semibold text-slate-600">
                      Jumlah Item
                    </th>
                    <th className="whitespace-nowrap px-6 py-3 text-right font-semibold text-slate-600">
                      Total Pengeluaran
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {[...dailyBreakdown].reverse().map((day) => (
                    <tr key={day.date} className="hover:bg-slate-50/50">
                      <td className="px-6 py-3.5 font-medium text-slate-900">
                        {formatDate(day.date)}
                      </td>
                      <td className="px-6 py-3.5 text-right text-slate-600">
                        {day.count} item
                      </td>
                      <td className="px-6 py-3.5 text-right font-semibold text-slate-900">
                        {formatRp(day.totalAmount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Detailed Items DataTable */}
          <div className="rounded-[24px] border border-slate-200 bg-white p-6 shadow-soft">
            <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                Rincian Transaksi Pengeluaran
              </h2>
              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={tableSearch}
                  onChange={(e) => {
                    setTableSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Cari di tabel rincian..."
                  className="h-10 w-full rounded-xl border border-slate-200 pl-10 pr-4 text-sm outline-none transition-all focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-100 bg-slate-50/50">
                  <tr>
                    <th className="whitespace-nowrap px-4 py-3 font-semibold text-slate-600">
                      No
                    </th>
                    <th className="whitespace-nowrap px-4 py-3 font-semibold text-slate-600">
                      <button
                        type="button"
                        onClick={() => toggleSort("date")}
                        className="inline-flex items-center gap-1.5 hover:text-slate-900"
                      >
                        Tanggal
                        {renderSortIcon("date")}
                      </button>
                    </th>
                    <th className="whitespace-nowrap px-4 py-3 font-semibold text-slate-600">
                      <button
                        type="button"
                        onClick={() => toggleSort("description")}
                        className="inline-flex items-center gap-1.5 hover:text-slate-900"
                      >
                        Keterangan
                        {renderSortIcon("description")}
                      </button>
                    </th>
                    <th className="whitespace-nowrap px-4 py-3 font-semibold text-slate-600">
                      <button
                        type="button"
                        onClick={() => toggleSort("outlet")}
                        className="inline-flex items-center gap-1.5 hover:text-slate-900"
                      >
                        Outlet
                        {renderSortIcon("outlet")}
                      </button>
                    </th>
                    <th className="whitespace-nowrap px-4 py-3 font-semibold text-slate-600">
                      <button
                        type="button"
                        onClick={() => toggleSort("employee")}
                        className="inline-flex items-center gap-1.5 hover:text-slate-900"
                      >
                        Dicatat Oleh
                        {renderSortIcon("employee")}
                      </button>
                    </th>
                    <th className="whitespace-nowrap px-4 py-3 font-semibold text-slate-600">
                      Nota
                    </th>
                    <th className="whitespace-nowrap px-4 py-3 text-right font-semibold text-slate-600">
                      <button
                        type="button"
                        onClick={() => toggleSort("amount")}
                        className="ml-auto inline-flex items-center gap-1.5 hover:text-slate-900"
                      >
                        Nominal
                        {renderSortIcon("amount")}
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleItems.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="px-4 py-8 text-center text-slate-500"
                      >
                        Data tidak ditemukan.
                      </td>
                    </tr>
                  ) : (
                    visibleItems.map((item, idx) => (
                      <tr key={item.id} className="hover:bg-slate-50/50">
                        <td className="whitespace-nowrap px-4 py-3 text-slate-500">
                          {(safePage - 1) * pageSize + idx + 1}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                          {formatDate(item.expenseDateIso)}
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-900">
                          {item.description}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                          {item.outletName}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                          {item.employeeName}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          {item.receiptUrl ? (
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewTarget({
                                  description: item.description,
                                  amount: item.amount,
                                  receiptUrl: item.receiptUrl!,
                                  dateLabel: formatDate(item.expenseDateIso),
                                })
                              }
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-indigo-400 hover:text-indigo-600"
                            >
                              <FileImage className="h-3.5 w-3.5" />
                              Lihat Nota
                            </button>
                          ) : (
                            <Badge tone="default">Tanpa Nota</Badge>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-semibold text-slate-900">
                          {formatRp(item.amount)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="mt-5 flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-slate-500">
                Menampilkan {firstItem}-{lastItem} dari {filteredItems.length}{" "}
                transaksi
              </p>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="h-9 rounded-xl border px-3 py-1.5 text-xs"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="h-4 w-4" />
                  Sebelumnya
                </Button>
                <span className="rounded-xl bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700">
                  {safePage}/{totalPages}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  className="h-9 rounded-xl border px-3 py-1.5 text-xs"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Berikutnya
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </div>
        </>
      )}

      <ReceiptPreviewModal
        target={previewTarget}
        onClose={() => setPreviewTarget(null)}
      />
    </div>
  );
}
