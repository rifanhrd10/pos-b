"use client";

import { useCallback, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BarChart2,
  Building2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileImage,
  Pencil,
  Plus,
  Receipt,
  Search,
  Trash2,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import {
  createDailyExpense,
  deleteDailyExpense,
  updateDailyExpense,
} from "@/actions/expenses";
import { PageHeader } from "@/components/layout/page-header";
import { DropifyUpload } from "@/components/shared/dropify-upload";
import { ExportExcelButton } from "@/components/shared/export-excel-button";
import { KpiCard } from "@/components/shared/kpi-card";
import {
  ReceiptPreviewModal,
  type ReceiptPreviewTarget,
} from "@/components/shared/receipt-preview-modal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CurrencyInput } from "@/components/ui/currency-input";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { formatDate, formatRp } from "@/lib/format";

type OutletOption = {
  id: string;
  name: string;
  isActive: boolean;
};

type ExpenseItem = {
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

type SortKey = "date" | "description" | "outlet" | "employee" | "amount";
type SortDir = "asc" | "desc";

type Props = {
  expenses: ExpenseItem[];
  outlets: OutletOption[];
  activeOutletId: string | null;
  initialFilters: {
    scope: string;
    startStr: string;
    endStr: string;
    outletId: string;
    search: string;
    todayKey: string;
  };
  todaySummary: {
    totalAmount: number;
    totalCount: number;
  };
};

function formatTimeID(iso: string) {
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

export function ExpensesClient({
  expenses,
  outlets,
  activeOutletId,
  initialFilters,
  todaySummary,
}: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  // DataTable state (client-side instant search, outlet filter, sort, pagination)
  const [searchText, setSearchText] = useState(initialFilters.search);
  const [outletFilter, setOutletFilter] = useState(initialFilters.outletId || "all");
  const [startDate, setStartDate] = useState(initialFilters.startStr);
  const [endDate, setEndDate] = useState(initialFilters.endStr);
  const [sortKey, setSortKey] = useState<SortKey>("date");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Modal state
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<ExpenseItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ExpenseItem | null>(null);
  const [previewTarget, setPreviewTarget] = useState<ReceiptPreviewTarget | null>(null);

  // Form fields
  const defaultOutletId = activeOutletId || outlets[0]?.id || "";
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState<number>(0);
  const [expenseDate, setExpenseDate] = useState(initialFilters.todayKey);
  const [outletId, setOutletId] = useState(defaultOutletId);
  const [receiptUrl, setReceiptUrl] = useState("");
  const [isUploadingReceipt, setIsUploadingReceipt] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const filteredExpenses = useMemo(() => {
    const query = searchText.trim().toLowerCase();

    const matched = expenses.filter((item) => {
      const matchesOutlet =
        outletFilter === "all" || item.outletId === outletFilter;
      const matchesQuery =
        query.length === 0 ||
        item.description.toLowerCase().includes(query) ||
        (item.outletName ?? "").toLowerCase().includes(query) ||
        (item.employeeName ?? "").toLowerCase().includes(query);
      return matchesOutlet && matchesQuery;
    });

    const sorted = [...matched].sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case "date":
          cmp = a.expenseDateIso.localeCompare(b.expenseDateIso);
          break;
        case "description":
          cmp = a.description.localeCompare(b.description, "id");
          break;
        case "outlet":
          cmp = (a.outletName ?? "").localeCompare(b.outletName ?? "", "id");
          break;
        case "employee":
          cmp = (a.employeeName ?? "").localeCompare(b.employeeName ?? "", "id");
          break;
        case "amount":
          cmp = a.amount - b.amount;
          break;
      }
      return sortDir === "asc" ? cmp : -cmp;
    });

    return sorted;
  }, [expenses, searchText, outletFilter, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredExpenses.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const visibleExpenses = filteredExpenses.slice(
    (safePage - 1) * pageSize,
    safePage * pageSize,
  );
  const firstItem =
    filteredExpenses.length === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const lastItem = Math.min(safePage * pageSize, filteredExpenses.length);

  const filteredStats = useMemo(() => {
    const totalAmount = filteredExpenses.reduce(
      (sum, item) => sum + item.amount,
      0,
    );
    const withReceipt = filteredExpenses.filter((item) =>
      Boolean(item.receiptUrl),
    ).length;
    return {
      totalAmount,
      totalCount: filteredExpenses.length,
      withReceipt,
    };
  }, [filteredExpenses]);

  const exportData = useMemo(
    () =>
      filteredExpenses.map((item) => ({
        tanggal: `${item.dateKey} ${formatTimeID(item.expenseDateIso)}`,
        keterangan: item.description,
        outlet: item.outletName ?? "Pusat / Umum",
        dicatatOleh: item.employeeName ?? "-",
        nominal: item.amount,
        nota: item.receiptUrl ?? "-",
      })),
    [filteredExpenses],
  );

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

  const applyPeriodNavigation = useCallback(
    (next: {
      scope: string;
      start?: string;
      end?: string;
      outletId?: string;
    }) => {
      const params = new URLSearchParams();
      params.set("scope", next.scope);

      if (next.scope === "custom") {
        params.set("start_date", next.start ?? startDate);
        params.set("end_date", next.end ?? endDate);
      }

      const targetOutlet = next.outletId ?? outletFilter;
      if (targetOutlet) params.set("outletId", targetOutlet);

      router.push(`/expenses?${params.toString()}`);
    },
    [endDate, outletFilter, router, startDate],
  );

  const handleDateRangeChange = useCallback(
    (nextStart: string, nextEnd: string) => {
      setStartDate(nextStart);
      setEndDate(nextEnd);
      setPage(1);
      applyPeriodNavigation({
        scope: "custom",
        start: nextStart,
        end: nextEnd,
      });
    },
    [applyPeriodNavigation],
  );

  function openCreateModal() {
    setEditingItem(null);
    setDescription("");
    setAmount(0);
    setExpenseDate(initialFilters.todayKey);
    setOutletId(outletFilter !== "all" ? outletFilter : defaultOutletId);
    setReceiptUrl("");
    setFormError(null);
    setIsFormOpen(true);
  }

  function openEditModal(item: ExpenseItem) {
    setEditingItem(item);
    setDescription(item.description);
    setAmount(item.amount);
    setExpenseDate(item.dateKey);
    setOutletId(item.outletId ?? "");
    setReceiptUrl(item.receiptUrl ?? "");
    setFormError(null);
    setIsFormOpen(true);
  }

  function handleSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (isUploadingReceipt) return;
    setFormError(null);

    if (!description.trim()) {
      setFormError("Keterangan pengeluaran wajib diisi.");
      return;
    }
    if (!amount || amount <= 0) {
      setFormError("Nominal pengeluaran harus lebih dari 0.");
      return;
    }

    const fd = new FormData();
    fd.set("description", description.trim());
    fd.set("amount", String(Math.round(amount)));
    fd.set("expenseDate", expenseDate);
    fd.set("outletId", outletId || "");
    fd.set("receiptUrl", receiptUrl || "");

    startTransition(async () => {
      const res = editingItem
        ? await updateDailyExpense(editingItem.id, fd)
        : await createDailyExpense(fd);

      if (res.error) {
        setFormError(res.error);
        return;
      }

      toast.success(
        editingItem
          ? "Pengeluaran berhasil diperbarui"
          : "Pengeluaran berhasil dicatat",
      );
      setIsFormOpen(false);
      router.refresh();
    });
  }

  function handleConfirmDelete() {
    if (!deleteTarget) return;

    startTransition(async () => {
      const res = await deleteDailyExpense(deleteTarget.id);
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success("Pengeluaran berhasil dihapus");
      setDeleteTarget(null);
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pengeluaran Hari Ini"
        description="Catat pengeluaran operasional harian seperti es batu, galon, dan kebutuhan kasir beserta foto nota."
        breadcrumb="POS Kasir / Pengeluaran Harian"
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            <ExportExcelButton
              data={exportData}
              filename={`pengeluaran-${initialFilters.startStr}-${initialFilters.endStr}`}
              columns={[
                { key: "tanggal", label: "Tanggal" },
                { key: "keterangan", label: "Keterangan" },
                { key: "outlet", label: "Outlet" },
                { key: "dicatatOleh", label: "Dicatat Oleh" },
                { key: "nominal", label: "Nominal" },
                { key: "nota", label: "Nota" },
              ]}
            />
            <Button type="button" onClick={openCreateModal}>
              <Plus size={16} className="mr-2" />
              Tambah Pengeluaran
            </Button>
          </div>
        }
      />

      {/* KPI Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Pengeluaran Hari Ini"
          value={formatRp(todaySummary.totalAmount)}
          icon={<Wallet className="h-5 w-5" />}
          color="orange"
        />
        <KpiCard
          label="Catatan Hari Ini"
          value={`${todaySummary.totalCount} item`}
          icon={<Receipt className="h-5 w-5" />}
          color="blue"
        />
        <KpiCard
          label="Total Periode Dipilih"
          value={formatRp(filteredStats.totalAmount)}
          icon={<BarChart2 className="h-5 w-5" />}
          color="purple"
        />
        <KpiCard
          label="Nota Terlampir"
          value={`${filteredStats.withReceipt} / ${filteredStats.totalCount}`}
          icon={<FileImage className="h-5 w-5" />}
          color="green"
        />
      </div>

      {/* Unified DataTable Card */}
      <div className="rounded-[24px] border border-slate-200 bg-white p-6 shadow-soft">
        {/* DataTable Controls */}
        <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full lg:max-w-sm">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => {
                setSearchText(e.target.value);
                setPage(1);
              }}
              placeholder="Cari keterangan, outlet, atau kasir..."
              className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <DateRangePicker
              from={startDate}
              to={endDate}
              onRangeChange={handleDateRangeChange}
              className="w-full sm:w-[230px] min-w-0 text-slate-700"
            />

            {outlets.length > 0 && (
              <div className="relative">
                <select
                  value={outletFilter}
                  onChange={(e) => {
                    const nextOutlet = e.target.value;
                    setOutletFilter(nextOutlet);
                    setPage(1);
                    applyPeriodNavigation({
                      scope: initialFilters.scope,
                      outletId: nextOutlet,
                    });
                  }}
                  aria-label="Filter outlet"
                  className="h-10 appearance-none rounded-xl border border-slate-200 bg-white pl-3.5 pr-9 text-sm font-medium text-slate-700 outline-none transition hover:border-slate-300 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                >
                  <option value="all">Semua Outlet</option>
                  {outlets.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              </div>
            )}
          </div>
        </div>

        {/* Table */}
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
                <th className="whitespace-nowrap px-4 py-3 text-right font-semibold text-slate-600">
                  Aksi
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleExpenses.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-4 py-10 text-center text-slate-500"
                  >
                    {searchText.trim()
                      ? `Pengeluaran dengan kata kunci "${searchText}" tidak ditemukan.`
                      : "Belum ada catatan pengeluaran pada periode ini."}
                  </td>
                </tr>
              ) : (
                visibleExpenses.map((item, idx) => {
                  const rowNumber = (safePage - 1) * pageSize + idx + 1;
                  return (
                    <tr
                      key={item.id}
                      className="transition-colors hover:bg-slate-50/50"
                    >
                      <td className="whitespace-nowrap px-4 py-3 text-slate-500">
                        {rowNumber}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                        <div className="font-medium text-slate-900">
                          {formatDate(item.expenseDateIso)}
                        </div>
                        <div className="text-xs text-slate-400">
                          {formatTimeID(item.expenseDateIso)} WIB
                        </div>
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-900">
                        {item.description}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                        {item.outletName ? (
                          <span className="inline-flex items-center gap-1.5">
                            <Building2 className="h-3.5 w-3.5 text-slate-400" />
                            {item.outletName}
                          </span>
                        ) : (
                          <span className="text-slate-400">Pusat / Umum</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                        {item.employeeName || "-"}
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
                                dateLabel: `${formatDate(item.expenseDateIso)} • ${formatTimeID(item.expenseDateIso)} WIB`,
                              })
                            }
                            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-1 pr-2.5 text-xs font-medium text-slate-700 transition hover:border-indigo-400 hover:text-indigo-600"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={item.receiptUrl}
                              alt={`Nota ${item.description}`}
                              className="h-8 w-8 rounded-lg object-cover"
                            />
                            <span>Lihat Nota</span>
                          </button>
                        ) : (
                          <Badge tone="default">Tanpa Nota</Badge>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-semibold text-slate-900">
                        {formatRp(item.amount)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(item)}
                            className="rounded-xl p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-700"
                            title="Edit pengeluaran"
                          >
                            <Pencil size={15} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(item)}
                            className="rounded-xl p-2 text-slate-500 transition hover:bg-rose-50 hover:text-rose-600"
                            title="Hapus pengeluaran"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="mt-5 flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-3 text-sm text-slate-500">
            <div className="relative">
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                aria-label="Jumlah baris per halaman"
                className="h-9 appearance-none rounded-xl border border-slate-200 bg-white pl-3 pr-8 text-xs font-semibold text-slate-700 outline-none transition hover:border-slate-300 focus:border-indigo-500"
              >
                <option value={10}>10 baris</option>
                <option value={25}>25 baris</option>
                <option value={50}>50 baris</option>
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            </div>
            <p>
              Menampilkan {firstItem}-{lastItem} dari {filteredExpenses.length}{" "}
              pengeluaran
            </p>
          </div>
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

      {/* Create / Edit Modal */}
      <Modal
        open={isFormOpen}
        onClose={() => setIsFormOpen(false)}
        title={editingItem ? "Edit Pengeluaran" : "Tambah Pengeluaran Hari Ini"}
        size="md"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError ? (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
              {formError}
            </div>
          ) : null}

          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-700">
              Keterangan <span className="text-rose-500">*</span>
            </label>
            <Input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Contoh: Beli es batu 2 kantong, Beli air galon"
              required
              autoFocus
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">
                Nominal <span className="text-rose-500">*</span>
              </label>
              <CurrencyInput
                value={amount || ""}
                onValueChange={(val) => setAmount(val)}
                placeholder="Rp0"
                required
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">
                Tanggal
              </label>
              <Input
                type="date"
                value={expenseDate}
                onChange={(e) => setExpenseDate(e.target.value)}
              />
            </div>
          </div>

          {outlets.length > 0 && (
            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">
                Outlet
              </label>
              <Select
                value={outletId}
                onChange={(e) => setOutletId(e.target.value)}
              >
                <option value="">Pusat / Umum</option>
                {outlets.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </Select>
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-700">
              Upload Nota (Kompres Otomatis)
            </label>
            <DropifyUpload
              value={receiptUrl}
              onChange={setReceiptUrl}
              onUploadingChange={setIsUploadingReceipt}
              disabled={isPending}
              compress
              label="Seret & lepas foto nota di sini, atau klik untuk upload"
              hint="Otomatis dikompres sebelum diunggah (JPG, PNG, WEBP)"
              previewAlt="Foto nota pengeluaran"
            />
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setIsFormOpen(false)}
            >
              Batal
            </Button>
            <Button
              type="submit"
              disabled={isPending || isUploadingReceipt}
              isLoading={isPending}
            >
              {isUploadingReceipt
                ? "Mengunggah nota..."
                : editingItem
                  ? "Simpan Perubahan"
                  : "Simpan Pengeluaran"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title="Hapus Pengeluaran"
        size="sm"
      >
        <p className="text-sm text-slate-600">
          Yakin ingin menghapus pengeluaran{" "}
          <span className="font-semibold text-slate-900">
            {deleteTarget?.description}
          </span>{" "}
          senilai{" "}
          <span className="font-semibold text-slate-900">
            {deleteTarget ? formatRp(deleteTarget.amount) : ""}
          </span>
          ?
        </p>
        <div className="mt-6 flex justify-end gap-3">
          <Button variant="secondary" onClick={() => setDeleteTarget(null)}>
            Batal
          </Button>
          <Button
            variant="danger"
            onClick={handleConfirmDelete}
            disabled={isPending}
            isLoading={isPending}
          >
            Hapus
          </Button>
        </div>
      </Modal>

      {/* Receipt Preview Modal */}
      <ReceiptPreviewModal
        target={previewTarget}
        onClose={() => setPreviewTarget(null)}
      />
    </div>
  );
}
