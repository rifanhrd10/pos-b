"use client";

import { useState } from "react";
import { FileImage, Loader2, Plus, Receipt, RefreshCw, Search, Trash2, Wallet } from "lucide-react";
import {
  createKasirExpense,
  deleteKasirExpense,
  getKasirTodayExpenses,
  type PosExpenseItem,
} from "@/actions/kasir";
import { DropifyUpload } from "@/components/shared/dropify-upload";
import {
  ReceiptPreviewModal,
  type ReceiptPreviewTarget,
} from "@/components/shared/receipt-preview-modal";
import { CurrencyInput } from "@/components/ui/currency-input";
import { emitToast } from "@/components/ui/toast-provider";
import { formatRp } from "@/lib/format";

interface PosExpensesPanelProps {
  outletName: string;
  initialExpenses: PosExpenseItem[];
  initialTotalAmount: number;
  todayKey: string;
  onTotalChange?: (total: number) => void;
}

export function PosExpensesPanel({
  outletName,
  initialExpenses,
  initialTotalAmount,
  todayKey,
  onTotalChange,
}: PosExpensesPanelProps) {
  const [expenses, setExpenses] = useState<PosExpenseItem[]>(initialExpenses);
  const [totalAmount, setTotalAmount] = useState<number>(initialTotalAmount);
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [receiptUrl, setReceiptUrl] = useState("");
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [previewTarget, setPreviewTarget] = useState<ReceiptPreviewTarget | null>(null);

  const reloadExpenses = async () => {
    setRefreshing(true);
    try {
      const data = await getKasirTodayExpenses();
      setExpenses(data.expenses);
      setTotalAmount(data.totalAmount);
      onTotalChange?.(data.totalAmount);
    } catch {
      emitToast({ title: "Gagal memuat ulang pengeluaran", tone: "error" });
    } finally {
      setRefreshing(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (uploading) return;
    const desc = description.trim();
    const numericAmount = Number(amount);
    if (desc.length < 2) {
      emitToast({ title: "Keterangan pengeluaran minimal 2 karakter", tone: "error" });
      return;
    }
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      emitToast({ title: "Nominal harus lebih besar dari Rp 0", tone: "error" });
      return;
    }

    setSaving(true);
    try {
      const fd = new FormData();
      fd.set("description", desc);
      fd.set("amount", String(numericAmount));
      fd.set("expenseDate", todayKey);
      if (receiptUrl) fd.set("receiptUrl", receiptUrl);

      const res = await createKasirExpense(fd);
      if (res.error) {
        emitToast({ title: res.error, tone: "error" });
        return;
      }

      emitToast({ title: "Pengeluaran harian berhasil dicatat", tone: "success" });
      setDescription("");
      setAmount("");
      setReceiptUrl("");
      await reloadExpenses();
    } catch {
      emitToast({ title: "Terjadi kesalahan saat menyimpan pengeluaran", tone: "error" });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    try {
      const res = await deleteKasirExpense(id);
      if (res.error) {
        emitToast({ title: res.error, tone: "error" });
        return;
      }
      emitToast({ title: "Pengeluaran dihapus", tone: "info" });
      await reloadExpenses();
    } catch {
      emitToast({ title: "Gagal menghapus pengeluaran", tone: "error" });
    } finally {
      setDeletingId(null);
    }
  };

  const filteredExpenses = expenses.filter((item) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      item.description.toLowerCase().includes(q) ||
      (item.employeeName ?? "").toLowerCase().includes(q)
    );
  });

  const formatTime = (iso: string) =>
    new Date(iso).toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
    });

  return (
    <div className="space-y-5">
      {/* Header Summary Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900">Pengeluaran Harian Outlet</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Catat biaya operasional harian {outletName} ({todayKey}) langsung dari kasir.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="bg-amber-50 border border-amber-200/80 rounded-xl px-4 py-2.5 flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-amber-500/15 flex items-center justify-center text-amber-600">
              <Wallet className="w-4 h-4" />
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-amber-700">
                Total Hari Ini ({expenses.length} Nota)
              </p>
              <p className="text-base font-black text-slate-900 font-mono">{formatRp(totalAmount)}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={reloadExpenses}
            disabled={refreshing}
            className="p-2.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-600 transition-colors cursor-pointer disabled:opacity-50"
            title="Refresh data pengeluaran"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Main Split: Form Left (5 cols), List Right (7 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Form Card */}
        <form
          onSubmit={handleCreate}
          className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm space-y-4"
        >
          <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
            <Plus className="w-4 h-4 text-blue-600" />
            <h3 className="text-sm font-bold text-slate-800">Tambah Pengeluaran</h3>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 block">
              Keterangan Pengeluaran <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Contoh: Beli es batu, galon air, plastik kemasan..."
              maxLength={255}
              required
              className="w-full px-3.5 py-2.5 text-xs bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-100 transition-all"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 block">
              Nominal (Rp) <span className="text-rose-500">*</span>
            </label>
            <CurrencyInput
              value={amount}
              onValueChange={(val) => setAmount(val > 0 ? String(val) : "")}
              placeholder="0"
              required
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 block">
              Foto Nota / Bukti (Opsional)
            </label>
            <DropifyUpload
              value={receiptUrl}
              onChange={setReceiptUrl}
              onUploadingChange={setUploading}
              compress
              label="Upload atau seret foto nota di sini"
              hint="JPG, PNG, WEBP — otomatis dikompresi"
            />
          </div>

          <button
            type="submit"
            disabled={saving || uploading}
            className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-lg shadow-blue-200 transition-all cursor-pointer active:scale-[0.99]"
          >
            {saving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" /> Menyimpan...
              </>
            ) : (
              <>
                <Plus className="w-4 h-4" /> Simpan Pengeluaran
              </>
            )}
          </button>
        </form>

        {/* Expenses List Card */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Receipt className="w-4 h-4 text-slate-500" />
              <h3 className="text-sm font-bold text-slate-800">Daftar Pengeluaran Hari Ini</h3>
            </div>
            <div className="relative w-full sm:w-56">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari keterangan..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-blue-500"
              />
            </div>
          </div>

          {filteredExpenses.length === 0 ? (
            <div className="py-14 flex flex-col items-center justify-center text-center text-slate-400 bg-slate-50/70 rounded-xl border border-dashed border-slate-200">
              <Receipt className="w-9 h-9 mb-2 stroke-1 text-slate-300" />
              <p className="text-xs font-medium text-slate-500">
                {search
                  ? "Tidak ada pengeluaran yang cocok dengan pencarian."
                  : "Belum ada pengeluaran tercatat hari ini."}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-xl overflow-hidden">
              {filteredExpenses.map((item) => (
                <div
                  key={item.id}
                  className="p-3.5 bg-white hover:bg-slate-50/70 transition-colors flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-slate-800 truncate">{item.description}</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      {formatTime(item.expenseDateIso)}
                      {item.employeeName ? ` • ${item.employeeName}` : ""}
                    </p>
                  </div>

                  <div className="flex items-center gap-2.5 flex-shrink-0">
                    {item.receiptUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewTarget({
                            description: item.description,
                            amount: item.amount,
                            receiptUrl: item.receiptUrl!,
                            dateLabel: `${item.dateKey} • ${formatTime(item.expenseDateIso)}`,
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-600 text-[11px] font-semibold transition-colors cursor-pointer"
                      >
                        <FileImage className="w-3.5 h-3.5" /> Nota
                      </button>
                    )}

                    <span className="text-xs font-extrabold text-slate-900 font-mono min-w-[90px] text-right">
                      {formatRp(item.amount)}
                    </span>

                    <button
                      type="button"
                      disabled={deletingId === item.id}
                      onClick={() => handleDelete(item.id)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer disabled:opacity-50"
                      title="Hapus pengeluaran"
                    >
                      {deletingId === item.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <ReceiptPreviewModal target={previewTarget} onClose={() => setPreviewTarget(null)} />
    </div>
  );
}
