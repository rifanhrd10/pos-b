"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Ban, Loader2, RotateCcw, X } from "lucide-react";
import { toast } from "sonner";
import { cancelTransactionAction } from "@/actions/transactions";
import { formatRp } from "@/lib/format";

const QUICK_REASONS = [
  "Salah input menu",
  "Pelanggan membatalkan",
  "Salah metode / nominal bayar",
  "Transaksi duplikat",
];

export interface CancelableOrderInfo {
  id: string;
  orderNumber: string;
  totalAmount: number;
  cashierName: string;
  method: string;
  itemCount: number;
}

interface CancelTransactionModalProps {
  order: CancelableOrderInfo | null;
  onClose: () => void;
  onCancelled?: (orderId: string, reason: string) => void;
}

export function CancelTransactionModal({
  order,
  onClose,
  onCancelled,
}: CancelTransactionModalProps) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    if (order) {
      setReason("");
      setError(null);
    }
  }, [order?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!order) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isPending) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [order, isPending, onClose]);

  if (!order) return null;

  const handleConfirm = () => {
    const trimmed = reason.trim();
    if (trimmed.length < 3) {
      setError("Pilih atau ketik alasan pembatalan (minimal 3 karakter).");
      return;
    }

    setError(null);
    startTransition(async () => {
      const res = await cancelTransactionAction(order.id, trimmed);
      if (!res.ok) {
        setError(res.error);
        toast.error(res.error);
        return;
      }

      toast.success(
        res.restoredStockQty > 0
          ? `Transaksi #${res.orderNumber} dibatalkan (${res.restoredStockQty} stok dikembalikan)`
          : `Transaksi #${res.orderNumber} berhasil dibatalkan`
      );
      onCancelled?.(order.id, trimmed);
      onClose();
      router.refresh();
    });
  };

  return (
    <div
      onClick={() => {
        if (!isPending) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg overflow-hidden rounded-[24px] border border-slate-200 bg-white shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 bg-rose-50/70 px-6 py-5">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-600">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">Batalkan Transaksi?</h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Order <span className="font-mono font-semibold text-slate-800">#{order.orderNumber}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isPending}
            onClick={onClose}
            aria-label="Tutup modal batal transaksi"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-white hover:text-slate-600 cursor-pointer disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-4 px-6 py-5">
          {/* Order summary */}
          <div className="grid grid-cols-3 gap-3 rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 text-xs">
            <div>
              <span className="block text-[11px] text-slate-400">Total Transaksi</span>
              <span className="mt-0.5 block font-mono text-sm font-bold text-slate-900">
                {formatRp(order.totalAmount)}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-slate-400">Kasir</span>
              <span className="mt-0.5 block truncate font-semibold text-slate-700">
                {order.cashierName}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-slate-400">Metode / Item</span>
              <span className="mt-0.5 block font-semibold text-slate-700">
                {order.method} · {order.itemCount} item
              </span>
            </div>
          </div>

          {/* Quick reasons */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700">
              Pilih Alasan Cepat
            </label>
            <div className="flex flex-wrap gap-2">
              {QUICK_REASONS.map((preset) => {
                const active = reason.trim() === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    disabled={isPending}
                    onClick={() => {
                      setReason(preset);
                      setError(null);
                    }}
                    className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition-all cursor-pointer ${
                      active
                        ? "border-rose-500 bg-rose-50 text-rose-700 shadow-xs"
                        : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Reason textarea */}
          <div className="space-y-1.5">
            <label
              htmlFor="void-reason-input"
              className="block text-xs font-semibold text-slate-700"
            >
              Alasan Pembatalan <span className="text-rose-500">*</span>
            </label>
            <textarea
              id="void-reason-input"
              rows={3}
              value={reason}
              maxLength={300}
              disabled={isPending}
              onChange={(e) => {
                setReason(e.target.value);
                if (error) setError(null);
              }}
              placeholder="Tuliskan alasan pembatalan transaksi..."
              className="w-full resize-none rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-800 outline-none transition-all focus:border-rose-400 focus:bg-white focus:ring-2 focus:ring-rose-100"
            />
            {error && <p className="text-xs font-medium text-rose-600">{error}</p>}
          </div>

          {/* Impact notice */}
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-800">
            <RotateCcw className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <p className="leading-relaxed">
              Status order berubah menjadi <strong>Dibatalkan (VOID)</strong>, omset laporan
              otomatis terpotong, serta stok produk terlacak &amp; kuota promo akan dikembalikan.
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 bg-slate-50/60 px-6 py-4">
          <button
            type="button"
            disabled={isPending}
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-50 cursor-pointer disabled:opacity-50"
          >
            Tutup
          </button>
          <button
            type="button"
            disabled={isPending || reason.trim().length < 3}
            onClick={handleConfirm}
            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm shadow-rose-200 transition-all hover:bg-rose-700 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isPending ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Membatalkan...
              </>
            ) : (
              <>
                <Ban className="h-3.5 w-3.5" /> Ya, Batalkan Transaksi
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

export function CancelTransactionButton({
  order,
  compact = false,
}: {
  order: CancelableOrderInfo;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 font-semibold transition-all hover:bg-rose-600 hover:text-white hover:border-rose-600 cursor-pointer ${
          compact ? "px-2.5 py-1.5 text-xs" : "px-3 py-1.5 text-xs"
        }`}
      >
        <Ban className="h-3.5 w-3.5" />
        <span>Batalkan</span>
      </button>
      <CancelTransactionModal
        order={open ? order : null}
        onClose={() => setOpen(false)}
      />
    </>
  );
}
