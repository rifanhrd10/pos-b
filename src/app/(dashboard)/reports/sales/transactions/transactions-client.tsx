"use client";

import { useState } from "react";
import Link from "next/link";
import { Ban, CheckCircle2, ChevronLeft, ChevronRight, ReceiptText, Search, TrendingUp, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  CancelTransactionModal,
  type CancelableOrderInfo,
} from "@/components/shared/cancel-transaction-modal";
import { formatRp } from "@/lib/format";

export interface TransactionRow {
  id: string;
  orderNumber: string;
  status: string;
  voidReason: string | null;
  orderType: string;
  outletName: string;
  tableName: string | null;
  createdAt: string;
  paidAt: string | null;
  cashierName: string;
  customerName: string;
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  serviceAmount: number;
  totalAmount: number;
  method: string;
  paymentStatus: string;
  itemCount: number;
  items: Array<{
    id: string;
    name: string;
    variantName: string | null;
    quantity: number;
    price: number;
    subtotal: number;
    notes: string | null;
  }>;
}

interface TransactionsClientProps {
  orders: TransactionRow[];
  summary: {
    paidCount: number;
    paidRevenue: number;
    voidCount: number;
    voidAmount: number;
  };
  total: number;
  page: number;
  pageSize: number;
  canVoid: boolean;
  currentStatus: "ALL" | "PAID" | "VOID";
  buildUrl: {
    start_date: string;
    end_date: string;
    outletId?: string;
    method?: string;
    cashierId?: string;
    search?: string;
  };
}

function formatMethodLabel(method: string) {
  const upper = method.toUpperCase();
  if (upper === "CASH") return { label: "Tunai", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" };
  if (upper === "QRIS" || upper === "QRIS_STATIC" || upper === "QRIS_DYNAMIC") {
    return { label: "QRIS", cls: "bg-blue-50 text-blue-700 border-blue-200" };
  }
  if (upper === "BANK_TRANSFER") {
    return { label: "Transfer Bank", cls: "bg-indigo-50 text-indigo-700 border-indigo-200" };
  }
  return { label: method || "—", cls: "bg-slate-50 text-slate-600 border-slate-200" };
}

function formatDateTimeWib(iso: string) {
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

export function TransactionsClient({
  orders,
  summary,
  total,
  page,
  pageSize,
  canVoid,
  currentStatus,
  buildUrl,
}: TransactionsClientProps) {
  const [selectedOrder, setSelectedOrder] = useState<CancelableOrderInfo | null>(null);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const makeQueryHref = (overrides: { status?: string; page?: number }) => {
    const sp = new URLSearchParams();
    sp.set("start_date", buildUrl.start_date);
    sp.set("end_date", buildUrl.end_date);
    if (buildUrl.outletId) sp.set("outletId", buildUrl.outletId);
    if (buildUrl.method) sp.set("method", buildUrl.method);
    if (buildUrl.cashierId) sp.set("cashierId", buildUrl.cashierId);
    if (buildUrl.search) sp.set("search", buildUrl.search);
    const nextStatus = overrides.status ?? currentStatus;
    if (nextStatus && nextStatus !== "ALL") sp.set("status", nextStatus);
    const nextPage = overrides.page ?? 1;
    if (nextPage > 1) sp.set("page", String(nextPage));
    return `/reports/sales/transactions?${sp.toString()}`;
  };

  return (
    <div className="space-y-6">
      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-[20px] border border-slate-200 bg-white p-5 shadow-soft">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Transaksi Lunas
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <CheckCircle2 className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 text-2xl font-extrabold text-slate-900">
            {summary.paidCount.toLocaleString("id-ID")}
            <span className="ml-1.5 text-sm font-medium text-slate-400">transaksi</span>
          </p>
        </div>

        <div className="rounded-[20px] border border-slate-200 bg-white p-5 shadow-soft">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Total Omset Lunas
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <TrendingUp className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 font-mono text-2xl font-extrabold text-slate-900">
            {formatRp(summary.paidRevenue)}
          </p>
        </div>

        <div className="rounded-[20px] border border-slate-200 bg-white p-5 shadow-soft">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Dibatalkan (Void)
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
              <XCircle className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 flex items-baseline justify-between gap-2">
            <p className="text-2xl font-extrabold text-rose-600">
              {summary.voidCount.toLocaleString("id-ID")}
              <span className="ml-1.5 text-sm font-medium text-slate-400">transaksi</span>
            </p>
            {summary.voidAmount > 0 && (
              <span className="font-mono text-xs font-semibold text-rose-500">
                {formatRp(summary.voidAmount)}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Transactions Card */}
      <div className="overflow-hidden rounded-[24px] border border-slate-200 bg-white shadow-soft">
        <div className="flex flex-col gap-3 border-b border-slate-100 px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <ReceiptText className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-semibold text-slate-900">Daftar Transaksi</h2>
              <p className="text-xs text-slate-500">
                {total.toLocaleString("id-ID")} transaksi ditemukan (Web POS &amp; Aplikasi Android)
              </p>
            </div>
          </div>

          {/* Quick Status Pills */}
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-1">
            {(
              [
                { key: "ALL", label: "Semua" },
                { key: "PAID", label: "Lunas" },
                { key: "VOID", label: "Dibatalkan" },
              ] as const
            ).map((tab) => {
              const active = currentStatus === tab.key;
              return (
                <Link
                  key={tab.key}
                  href={makeQueryHref({ status: tab.key, page: 1 })}
                  className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition-all ${
                    active
                      ? "bg-white text-indigo-700 shadow-xs"
                      : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  {tab.label}
                </Link>
              );
            })}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-100 bg-slate-50/70 text-[11px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="whitespace-nowrap px-5 py-3.5 font-semibold">Transaksi</th>
                <th className="whitespace-nowrap px-4 py-3.5 font-semibold">Kasir &amp; Pelanggan</th>
                <th className="whitespace-nowrap px-4 py-3.5 font-semibold">Detail Item</th>
                <th className="whitespace-nowrap px-4 py-3.5 text-right font-semibold">Total</th>
                <th className="whitespace-nowrap px-4 py-3.5 font-semibold">Metode</th>
                <th className="whitespace-nowrap px-4 py-3.5 font-semibold">Status</th>
                {canVoid && (
                  <th className="whitespace-nowrap px-5 py-3.5 text-right font-semibold">Aksi</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {orders.length === 0 ? (
                <tr>
                  <td
                    colSpan={canVoid ? 7 : 6}
                    className="px-6 py-14 text-center text-slate-400"
                  >
                    <Search className="mx-auto mb-2.5 h-7 w-7 text-slate-300" />
                    <p className="text-sm font-medium text-slate-500">
                      Tidak ada transaksi untuk filter ini.
                    </p>
                  </td>
                </tr>
              ) : (
                orders.map((order) => {
                  const isVoid = order.status === "VOID" || order.status === "CANCELLED";
                  const methodInfo = formatMethodLabel(order.method);
                  const taxAndService = order.taxAmount + order.serviceAmount;

                  return (
                    <tr
                      key={order.id}
                      className={`align-top transition-colors ${
                        isVoid ? "bg-rose-50/30 hover:bg-rose-50/50" : "hover:bg-slate-50/60"
                      }`}
                    >
                      <td className="whitespace-nowrap px-5 py-4">
                        <div
                          className={`font-mono text-xs font-bold ${
                            isVoid ? "text-slate-400 line-through" : "text-slate-900"
                          }`}
                        >
                          #{order.orderNumber}
                        </div>
                        <div className="mt-1 text-xs text-slate-500">
                          {formatDateTimeWib(order.paidAt ?? order.createdAt)}
                        </div>
                        <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-400">
                          <span>{order.outletName}</span>
                          <span>·</span>
                          <span>
                            {order.tableName
                              ? `Meja ${order.tableName}`
                              : order.orderType === "TAKEAWAY"
                                ? "Takeaway"
                                : "Dine In"}
                          </span>
                        </div>
                      </td>

                      <td className="whitespace-nowrap px-4 py-4">
                        <div className="text-xs font-semibold text-slate-800">
                          {order.cashierName}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500">
                          Pelanggan: {order.customerName}
                        </div>
                      </td>

                      <td className="min-w-[240px] px-4 py-4">
                        <div className="space-y-1 text-xs text-slate-600">
                          {order.items.map((item) => (
                            <div key={item.id} className="flex justify-between gap-3">
                              <span className="leading-snug">
                                <strong className="text-slate-800">{item.quantity}x</strong>{" "}
                                {item.name}
                                {item.variantName ? (
                                  <span className="text-slate-400"> ({item.variantName})</span>
                                ) : null}
                              </span>
                              <span className="shrink-0 font-mono text-slate-500">
                                {formatRp(item.subtotal)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </td>

                      <td className="whitespace-nowrap px-4 py-4 text-right">
                        <div
                          className={`font-mono text-sm font-bold ${
                            isVoid ? "text-slate-400 line-through" : "text-slate-900"
                          }`}
                        >
                          {formatRp(order.totalAmount)}
                        </div>
                        {(order.discountAmount > 0 || taxAndService > 0) && (
                          <div className="mt-1 space-y-0.5 text-[11px] text-slate-400">
                            {order.discountAmount > 0 && (
                              <div className="text-emerald-600">
                                Diskon -{formatRp(order.discountAmount)}
                              </div>
                            )}
                            {taxAndService > 0 && (
                              <div>Pajak/Svc +{formatRp(taxAndService)}</div>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="whitespace-nowrap px-4 py-4">
                        <span
                          className={`inline-flex rounded-lg border px-2.5 py-1 text-[11px] font-bold ${methodInfo.cls}`}
                        >
                          {methodInfo.label}
                        </span>
                      </td>

                      <td className="px-4 py-4">
                        {isVoid ? (
                          <div className="space-y-1">
                            <Badge tone="danger">Dibatalkan</Badge>
                            {order.voidReason && (
                              <p className="max-w-[200px] text-[11px] italic leading-snug text-rose-600">
                                &ldquo;{order.voidReason}&rdquo;
                              </p>
                            )}
                          </div>
                        ) : (
                          <Badge tone="success">Lunas</Badge>
                        )}
                      </td>

                      {canVoid && (
                        <td className="whitespace-nowrap px-5 py-4 text-right">
                          {isVoid ? (
                            <span className="text-xs font-medium text-slate-400">
                              Sudah dibatalkan
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedOrder({
                                  id: order.id,
                                  orderNumber: order.orderNumber,
                                  totalAmount: order.totalAmount,
                                  cashierName: order.cashierName,
                                  method: methodInfo.label,
                                  itemCount: order.itemCount,
                                })
                              }
                              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 transition-all hover:border-rose-600 hover:bg-rose-600 hover:text-white cursor-pointer"
                            >
                              <Ban className="h-3.5 w-3.5" />
                              <span>Batalkan</span>
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/50 px-6 py-3.5">
            <p className="text-xs text-slate-500">
              Halaman <strong className="text-slate-800">{page}</strong> dari{" "}
              <strong className="text-slate-800">{totalPages}</strong>
            </p>
            <div className="flex items-center gap-2">
              {page > 1 ? (
                <Link
                  href={makeQueryHref({ page: page - 1 })}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <ChevronLeft className="h-3.5 w-3.5" /> Sebelumnya
                </Link>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-xl border border-slate-100 bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-400">
                  <ChevronLeft className="h-3.5 w-3.5" /> Sebelumnya
                </span>
              )}
              {page < totalPages ? (
                <Link
                  href={makeQueryHref({ page: page + 1 })}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Berikutnya <ChevronRight className="h-3.5 w-3.5" />
                </Link>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-xl border border-slate-100 bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-400">
                  Berikutnya <ChevronRight className="h-3.5 w-3.5" />
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Cancel Modal */}
      <CancelTransactionModal
        order={selectedOrder}
        onClose={() => setSelectedOrder(null)}
      />
    </div>
  );
}
