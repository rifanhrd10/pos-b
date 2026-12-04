"use client";

import { useState } from "react";
import {
  Coffee,
  CheckCircle2,
  AlertCircle,
  ShoppingBag,
  Ban,
  Users,
  Clock,
  Play,
  Trash2,
  X,
} from "lucide-react";
import type { HeldOrderSummary } from "@/actions/kasir";

interface TableStatusInfo {
  tableId: string;
  tableName: string;
  status: "AVAILABLE" | "OCCUPIED" | "BILL_REQUESTED";
  orderId?: string | null;
  orderNumber?: string | null;
  totalAmount?: number;
  itemCount?: number;
}

interface TableSelectionProps {
  tables: Array<{ id: string; name: string; capacity: number }>;
  tableStatuses: TableStatusInfo[];
  heldOrders?: HeldOrderSummary[];
  selectedTableId: string | null;
  onSelectTable: (tableId: string | "takeaway") => void;
  onResumeHeldOrder?: (order: HeldOrderSummary) => void;
  onCancelHeldOrder?: (orderId: string) => void;
}

type FilterType = "Semua" | "Tersedia" | "Terisi" | "Menunggu" | "Tertahan";

const formatRp = (val: number) =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    minimumFractionDigits: 0,
  }).format(val);

function shortOrderCode(orderNumber?: string | null): string {
  if (!orderNumber) return "";
  const parts = orderNumber.split("-");
  return parts.length > 1 ? `#${parts[parts.length - 1]}` : orderNumber;
}

export function TableSelection({
  tables,
  tableStatuses,
  heldOrders = [],
  selectedTableId,
  onSelectTable,
  onResumeHeldOrder,
  onCancelHeldOrder,
}: TableSelectionProps) {
  const [filter, setFilter] = useState<FilterType>("Semua");
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);

  const getTableStatus = (tableId: string) => {
    return tableStatuses.find((ts) => ts.tableId === tableId);
  };

  const getDisplayStatus = (tableId: string): "Tersedia" | "Terisi" | "Menunggu Pembayaran" => {
    const status = getTableStatus(tableId);
    if (!status) return "Tersedia";
    switch (status.status) {
      case "OCCUPIED":
        return "Terisi";
      case "BILL_REQUESTED":
        return "Menunggu Pembayaran";
      default:
        return "Tersedia";
    }
  };

  const filteredTables = tables.filter((t) => {
    if (filter === "Semua" || filter === "Tertahan") return true;
    const displayStatus = getDisplayStatus(t.id);
    if (filter === "Tersedia") return displayStatus === "Tersedia";
    if (filter === "Terisi") return displayStatus === "Terisi";
    if (filter === "Menunggu") return displayStatus === "Menunggu Pembayaran";
    return true;
  });

  const availableCount = tables.filter((t) => getDisplayStatus(t.id) === "Tersedia").length;
  const occupiedCount = tables.filter((t) => getDisplayStatus(t.id) === "Terisi").length;
  const waitingCount = tables.filter((t) => getDisplayStatus(t.id) === "Menunggu Pembayaran").length;

  const isHeldView = filter === "Tertahan";

  return (
    <div className="space-y-4 h-full flex flex-col">
      {/* Header */}
      <div className="flex flex-wrap justify-between items-center gap-3 bg-white px-4 py-3.5 rounded-2xl border border-slate-200/80 shadow-sm flex-shrink-0">
        <div>
          <h2 className="text-base font-extrabold text-slate-900">Denah Layout Meja</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Pilih meja untuk mulai melayani, atau ketuk Takeaway untuk pesanan tanpa meja.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <div className="flex items-center gap-1.5 px-2.5 py-1 bg-slate-50 border border-slate-200/70 rounded-lg text-[11px]">
            <span className="w-2 h-2 rounded-full bg-slate-400"></span>
            <span className="text-slate-600 font-medium">
              Semua <strong className="text-slate-900">{tables.length}</strong>
            </span>
          </div>
          <div className="flex items-center gap-1.5 px-2.5 py-1 bg-emerald-50 border border-emerald-200/70 rounded-lg text-[11px]">
            <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
            <span className="text-emerald-700 font-medium">
              Tersedia <strong className="text-emerald-900">{availableCount}</strong>
            </span>
          </div>
          <div className="flex items-center gap-1.5 px-2.5 py-1 bg-rose-50 border border-rose-200/70 rounded-lg text-[11px]">
            <span className="w-2 h-2 rounded-full bg-rose-500"></span>
            <span className="text-rose-700 font-medium">
              Terisi <strong className="text-rose-900">{occupiedCount}</strong>
            </span>
          </div>
          {waitingCount > 0 && (
            <div className="flex items-center gap-1.5 px-2.5 py-1 bg-amber-50 border border-amber-200/70 rounded-lg text-[11px]">
              <span className="w-2 h-2 rounded-full bg-amber-500"></span>
              <span className="text-amber-700 font-medium">
                Menunggu <strong className="text-amber-900">{waitingCount}</strong>
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Filter Tabs & Takeaway CTA */}
      <div className="flex flex-wrap justify-between items-center gap-2.5 flex-shrink-0">
        <div className="flex flex-wrap gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200/60">
          {(["Semua", "Tersedia", "Terisi", "Menunggu"] as FilterType[]).map((tab) => (
            <button
              key={tab}
              onClick={() => setFilter(tab)}
              className={`text-xs font-semibold px-3.5 py-1.5 rounded-lg transition-all cursor-pointer ${
                filter === tab
                  ? "bg-white text-blue-600 shadow-sm"
                  : "text-slate-500 hover:text-slate-800"
              }`}
              type="button"
            >
              {tab}
            </button>
          ))}
          <button
            onClick={() => setFilter("Tertahan")}
            className={`text-xs font-semibold px-3.5 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-1.5 ${
              filter === "Tertahan"
                ? "bg-amber-500 text-white shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
            type="button"
          >
            <Clock className="w-3.5 h-3.5" />
            <span>Tertahan</span>
            {heldOrders.length > 0 && (
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                  filter === "Tertahan"
                    ? "bg-white/25 text-white"
                    : "bg-amber-100 text-amber-800"
                }`}
              >
                {heldOrders.length}
              </span>
            )}
          </button>
        </div>

        <button
          onClick={() => onSelectTable("takeaway")}
          className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl transition-all shadow-md shadow-indigo-100 cursor-pointer active:scale-95"
          type="button"
        >
          <ShoppingBag className="w-4 h-4" /> Pesanan Baru (Takeaway)
        </button>
      </div>

      {/* Compact Quick-Resume Strip (Single sleek row when viewing Tables) */}
      {!isHeldView && heldOrders.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1 flex-shrink-0">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-700 bg-amber-50 border border-amber-200/80 px-2.5 py-1.5 rounded-xl shrink-0">
            <Clock className="w-3.5 h-3.5 text-amber-600" />
            <span>Tertahan:</span>
          </div>
          {heldOrders.map((held) => (
            <div
              key={held.id}
              className="group flex items-center gap-1 bg-white hover:bg-amber-50/50 border border-slate-200 hover:border-amber-300 rounded-xl pl-2.5 pr-1.5 py-1 shadow-xs transition-all shrink-0"
            >
              <button
                type="button"
                onClick={() => onResumeHeldOrder?.(held)}
                className="flex items-center gap-2 text-left cursor-pointer"
                title={`Lanjutkan ${held.orderNumber}`}
              >
                <span className="text-[11px] font-bold text-slate-800">
                  {held.tableName ?? "Takeaway"}
                </span>
                <span className="text-[10px] font-mono text-slate-400">
                  {shortOrderCode(held.orderNumber)}
                </span>
                <span className="text-[11px] font-extrabold text-amber-700 font-mono">
                  {formatRp(held.totalAmount)}
                </span>
              </button>
              {onCancelHeldOrder && (
                confirmCancelId === held.id ? (
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmCancelId(null);
                      onCancelHeldOrder(held.id);
                    }}
                    onMouseLeave={() => setConfirmCancelId(null)}
                    className="px-2 py-0.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-bold transition-colors cursor-pointer"
                  >
                    Batal?
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmCancelId(held.id)}
                    className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                    title={`Batalkan ${held.orderNumber}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                )
              )}
            </div>
          ))}
        </div>
      )}

      {/* Main Scroll Area: Either Full Held Orders Grid OR Table Floor Grid */}
      <div className="flex-1 overflow-y-auto pr-1 pb-20 lg:pb-4">
        {isHeldView ? (
          heldOrders.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-slate-400 bg-white rounded-2xl border border-dashed border-slate-200 mt-1">
              <Clock className="w-10 h-10 mb-2 stroke-1 text-slate-300" />
              <p className="text-sm font-medium text-slate-500">Tidak ada pesanan tertahan saat ini</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {heldOrders.map((held) => (
                <div
                  key={held.id}
                  className="bg-white border border-slate-200 hover:border-amber-300 rounded-2xl p-4 shadow-sm flex flex-col justify-between gap-3 transition-all"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold">
                          {held.tableName ?? "Takeaway"}
                        </span>
                        <span className="text-xs font-mono font-bold text-slate-500">
                          {shortOrderCode(held.orderNumber)}
                        </span>
                      </div>
                      <p className="text-xs font-semibold text-slate-800 mt-2 truncate">
                        {held.customerName || "Pelanggan Umum"}
                      </p>
                      <p className="text-[11px] text-slate-400 mt-0.5 font-mono">
                        {held.orderNumber} &bull; {held.itemCount} item
                      </p>
                    </div>
                    <span className="text-sm font-black text-slate-900 font-mono whitespace-nowrap">
                      {formatRp(held.totalAmount)}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                    {onResumeHeldOrder && (
                      <button
                        type="button"
                        onClick={() => onResumeHeldOrder(held)}
                        className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-colors cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" /> Lanjutkan Pesanan
                      </button>
                    )}
                    {onCancelHeldOrder && (
                      confirmCancelId === held.id ? (
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmCancelId(null);
                            onCancelHeldOrder(held.id);
                          }}
                          onMouseLeave={() => setConfirmCancelId(null)}
                          className="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-colors cursor-pointer"
                        >
                          Ya, Batal
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmCancelId(held.id)}
                          className="p-2 rounded-xl text-rose-500 hover:bg-rose-50 border border-rose-200 transition-colors cursor-pointer"
                          title="Batalkan pesanan tertahan"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )
                    )}
                  </div>
                </div>
              ))}
            </div>
          )
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
              {filteredTables.map((table) => {
                const tableStatus = getTableStatus(table.id);
                const displayStatus = getDisplayStatus(table.id);
                const isActive = selectedTableId === table.id;

                let statusBg = "";
                let statusBorder = "";
                let badgeStyle = "";
                let statusDot = "";
                let statusTextColor = "";
                let StatusIcon = CheckCircle2;

                switch (displayStatus) {
                  case "Tersedia":
                    statusBg = "bg-white hover:bg-slate-50/80";
                    statusBorder = isActive
                      ? "border-emerald-500 ring-4 ring-emerald-500/20"
                      : "border-slate-200 hover:border-emerald-300";
                    badgeStyle = "bg-emerald-50 text-emerald-600";
                    statusDot = "bg-emerald-500";
                    statusTextColor = "text-emerald-700";
                    StatusIcon = CheckCircle2;
                    break;
                  case "Terisi":
                    statusBg = "bg-rose-50/40 hover:bg-rose-50/80";
                    statusBorder = isActive
                      ? "border-rose-500 ring-4 ring-rose-500/20"
                      : "border-rose-200 hover:border-rose-300";
                    badgeStyle = "bg-rose-100/80 text-rose-600";
                    statusDot = "bg-rose-500";
                    statusTextColor = "text-rose-700";
                    StatusIcon = Coffee;
                    break;
                  case "Menunggu Pembayaran":
                    statusBg = "bg-amber-50/40 hover:bg-amber-50/80";
                    statusBorder = isActive
                      ? "border-amber-500 ring-4 ring-amber-500/20"
                      : "border-amber-200 hover:border-amber-300";
                    badgeStyle = "bg-amber-100/80 text-amber-600";
                    statusDot = "bg-amber-500";
                    statusTextColor = "text-amber-700";
                    StatusIcon = AlertCircle;
                    break;
                }

                const hasActiveOrderInfo =
                  displayStatus !== "Tersedia" && (tableStatus?.itemCount ?? 0) > 0;

                return (
                  <button
                    key={table.id}
                    onClick={() => onSelectTable(table.id)}
                    className={`group relative flex min-h-28 flex-col justify-between overflow-hidden rounded-2xl border p-4 text-left shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md cursor-pointer ${statusBg} ${statusBorder}`}
                    type="button"
                  >
                    <div className="flex w-full items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-base font-extrabold tracking-tight text-slate-900 truncate">
                          {table.name}
                        </h3>
                        <div className="mt-0.5 flex items-center gap-1.5 text-xs font-medium text-slate-500">
                          <Users size={12} className="opacity-70" />
                          <span>{table.capacity} Kursi</span>
                          {hasActiveOrderInfo && (
                            <span className="text-slate-400">
                              &bull; {tableStatus?.itemCount} item
                            </span>
                          )}
                        </div>
                      </div>
                      <div className={`rounded-xl p-2 transition-colors flex-shrink-0 ${badgeStyle}`}>
                        <StatusIcon size={16} strokeWidth={2.5} />
                      </div>
                    </div>

                    <div className="mt-3 flex w-full items-center justify-between gap-2 pt-2 border-t border-slate-200/50">
                      <div className="flex items-center gap-1.5">
                        <div
                          className={`h-2 w-2 rounded-full ${statusDot} ${
                            isActive ? "animate-pulse" : ""
                          }`}
                        />
                        <span
                          className={`text-[11px] font-bold uppercase tracking-wider ${statusTextColor}`}
                        >
                          {displayStatus === "Menunggu Pembayaran" ? "Menunggu" : displayStatus}
                        </span>
                      </div>

                      {hasActiveOrderInfo && (
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-mono text-slate-400">
                            {shortOrderCode(tableStatus?.orderNumber)}
                          </span>
                          <span className="text-xs font-black text-slate-900 font-mono">
                            {formatRp(tableStatus?.totalAmount ?? 0)}
                          </span>
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            {filteredTables.length === 0 && (
              <div className="h-64 flex flex-col items-center justify-center text-slate-400 bg-white rounded-2xl border border-dashed border-slate-200 mt-2">
                <Ban className="w-10 h-10 mb-2 stroke-1" />
                <p className="text-sm font-medium">
                  Tidak ada meja dengan status &ldquo;{filter}&rdquo;
                </p>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
