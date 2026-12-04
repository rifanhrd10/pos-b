"use client";

import { ExternalLink, ImageOff } from "lucide-react";
import { useState } from "react";
import { Modal } from "@/components/ui/modal";
import { formatRp } from "@/lib/format";

export interface ReceiptPreviewTarget {
  description: string;
  amount: number;
  receiptUrl: string;
  dateLabel?: string;
}

export function ReceiptPreviewModal({
  target,
  onClose,
}: {
  target: ReceiptPreviewTarget | null;
  onClose: () => void;
}) {
  const [imgError, setImgError] = useState(false);

  return (
    <Modal open={!!target} onClose={onClose} title="Preview Nota Pengeluaran" size="md">
      {target && (
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-4 rounded-2xl bg-slate-50 p-4">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900">{target.description}</p>
              {target.dateLabel ? (
                <p className="mt-0.5 text-xs text-slate-500">{target.dateLabel}</p>
              ) : null}
            </div>
            <p className="shrink-0 text-sm font-bold text-slate-900">{formatRp(target.amount)}</p>
          </div>

          <div className="flex min-h-[240px] items-center justify-center overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 p-3">
            {imgError ? (
              <div className="flex flex-col items-center gap-2 py-8 text-center text-slate-400">
                <ImageOff className="h-8 w-8" />
                <p className="text-xs text-slate-500">Gambar nota tidak dapat dimuat</p>
              </div>
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={target.receiptUrl}
                alt={`Nota ${target.description}`}
                onError={() => setImgError(true)}
                className="max-h-[420px] max-w-full rounded-xl object-contain"
              />
            )}
          </div>

          <div className="flex justify-end">
            <a
              href={target.receiptUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-bayaro-blue hover:underline"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Buka gambar di tab baru
            </a>
          </div>
        </div>
      )}
    </Modal>
  );
}
