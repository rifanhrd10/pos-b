"use client";

import { useState, useTransition, useRef, useEffect, useMemo } from "react";
import {
  Wallet,
  Smartphone,
  ArrowLeft,
  Coins,
  QrCode,
  Loader2,
  CheckCircle,
  Landmark,
  X,
} from "lucide-react";
import { processPayment, confirmQrisPayment, checkPaymentStatus } from "@/actions/kasir";
import { resolvePreviewImageUrl } from "@/lib/image-url";

type OrderWithItems = {
  id: string;
  orderNumber: string;
  tableId: string | null;
  tableName?: string;
  orderType: string;
  subtotal: number;
  taxAmount: number;
  serviceAmount: number;
  discountAmount: number;
  totalAmount: number;
  items: Array<{
    id: string;
    name: string;
    variantName: string | null;
    price: number;
    quantity: number;
    subtotal: number;
    notes: string | null;
    toppings: Array<{ id: string; name: string; price: number }>;
  }>;
};

type PaymentMethodItem = {
  id: string;
  type: string;
  name: string;
  qrisImage?: string | null;
  qrisNote?: string | null;
  bankName?: string | null;
  accountNumber?: string | null;
  accountName?: string | null;
  isDynamicGateway?: boolean;
};

interface PaymentModalProps {
  order: OrderWithItems;
  paymentMethods: PaymentMethodItem[];
  onSuccess: (paymentId: string) => void;
  onClose: () => void;
  employeeId: string;
}

const formatCurrency = (amount: number) =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    minimumFractionDigits: 0,
  }).format(amount);

const roundUpCash = (value: number, step: number) =>
  Math.ceil(value / step) * step;

const formatShortRupiah = (value: number) => {
  if (value >= 1_000_000) {
    const jt = value / 1_000_000;
    return `Rp ${Number.isInteger(jt) ? jt : jt.toFixed(1)}jt`;
  }
  if (value >= 1_000) {
    return `Rp ${Math.round(value / 1_000)}rb`;
  }
  return formatCurrency(value);
};

export function PaymentModal({
  order,
  paymentMethods,
  onSuccess,
  onClose,
  employeeId,
}: PaymentModalProps) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  // Dynamic QRIS state
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [pendingPaymentId, setPendingPaymentId] = useState<string | null>(null);
  const [isPolling, setIsPolling] = useState(false);
  const [isDynamicQris, setIsDynamicQris] = useState(false);
  const [qrisSimulated, setQrisSimulated] = useState(false);
  const [imgError, setImgError] = useState(false);
  const pollingIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const expireTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (pollingIntervalRef.current) clearInterval(pollingIntervalRef.current);
      if (expireTimeoutRef.current) clearTimeout(expireTimeoutRef.current);
    };
  }, []);

  // Consolidate multiple CASH rows into a single Tunai button, keep each non-cash method by unique id
  const allMethods = useMemo<PaymentMethodItem[]>(() => {
    const cashMethod: PaymentMethodItem = {
      id: "CASH",
      type: "CASH",
      name: "Tunai / Cash",
      qrisImage: null,
      qrisNote: null,
      isDynamicGateway: false,
    };
    const nonCash = paymentMethods.filter((m) => m.type.toUpperCase() !== "CASH");
    // Prefer entries with uploaded /uploads image or latest valid setup if exact duplicate names exist
    return [cashMethod, ...nonCash];
  }, [paymentMethods]);

  const [selectedMethodId, setSelectedMethodId] = useState<string>("CASH");
  const [cashEntered, setCashEntered] = useState<string>("");
  const [referenceNo, setReferenceNo] = useState<string>("");

  const activeMethod =
    allMethods.find((m) => m.id === selectedMethodId) ?? allMethods[0];
  const activeType = activeMethod.type.toUpperCase();
  const isCash = activeType === "CASH";
  const isQris = activeType === "QRIS" || activeType === "QRIS_STATIC";
  const isBankTransfer = activeType === "BANK_TRANSFER";

  const grandTotal = order.totalAmount;
  const cashAmount = parseFloat(cashEntered) || 0;
  const changeAmount = cashAmount - grandTotal;

  const cashShortcuts = Array.from(
    new Set(
      [
        grandTotal,
        roundUpCash(grandTotal, 10_000),
        roundUpCash(grandTotal, 20_000),
        roundUpCash(grandTotal, 50_000),
        roundUpCash(grandTotal, 100_000),
      ].filter((amt) => amt >= grandTotal && amt > 0)
    )
  ).slice(0, 4);

  // Numpad handlers
  const handleNumPress = (val: string) => {
    setCashEntered((prev) => {
      if (prev === "" && val === "0") return prev;
      if (prev.length >= 10) return prev;
      return prev + val;
    });
  };
  const handleNumDelete = () => setCashEntered((prev) => prev.slice(0, -1));
  const handleNumClear = () => setCashEntered("");
  const handleExactAmount = () => setCashEntered(Math.round(grandTotal).toString());
  const handleShortcutCash = (amount: number) => setCashEntered(Math.round(amount).toString());

  const handleMethodSelect = (methodId: string) => {
    if (pollingIntervalRef.current) clearInterval(pollingIntervalRef.current);
    if (expireTimeoutRef.current) clearTimeout(expireTimeoutRef.current);
    setQrUrl(null);
    setPendingPaymentId(null);
    setIsPolling(false);
    setIsDynamicQris(false);
    setQrisSimulated(false);
    setImgError(false);
    setError(null);
    setSelectedMethodId(methodId);
  };

  const handleProcessPayment = () => {
    setError(null);
    startTransition(async () => {
      const result = await processPayment({
        orderId: order.id,
        employeeId,
        method: activeType,
        cashEntered: isCash ? cashAmount : undefined,
        referenceNo: !isCash && referenceNo.trim() ? referenceNo.trim() : undefined,
        paymentMethodId: !isCash ? activeMethod.id : undefined,
        settleImmediately: !activeMethod.isDynamicGateway,
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      const paymentId = (result.payment as { id: string }).id;

      // Dynamic gateway returns pending QR to poll
      if (activeMethod.isDynamicGateway && result.qrUrl) {
        setQrUrl(result.qrUrl);
        setPendingPaymentId(paymentId);
        setIsDynamicQris(true);
        setIsPolling(true);

        const interval = setInterval(async () => {
          const check = await checkPaymentStatus(paymentId);
          if (check.status === "PAID") {
            clearInterval(interval);
            pollingIntervalRef.current = null;
            setIsPolling(false);
            setQrisSimulated(true);
            setTimeout(() => onSuccess(paymentId), 1000);
          } else if (check.status === "FAILED" || check.status === "EXPIRED") {
            clearInterval(interval);
            pollingIntervalRef.current = null;
            setIsPolling(false);
            setError("Pembayaran gagal atau kadaluarsa. Silakan coba lagi.");
          }
        }, 3000);
        pollingIntervalRef.current = interval;

        const expireTimeout = setTimeout(() => {
          clearInterval(interval);
          pollingIntervalRef.current = null;
          setIsPolling(false);
          setError("Waktu pembayaran habis. Silakan coba lagi.");
        }, 5 * 60 * 1000);
        expireTimeoutRef.current = expireTimeout;
        return;
      }

      onSuccess(paymentId);
    });
  };

  const handleConfirmPendingQris = () => {
    if (!pendingPaymentId) return;
    startTransition(async () => {
      const result = await confirmQrisPayment(pendingPaymentId, employeeId);
      if (result.error) {
        setError(result.error);
        return;
      }
      onSuccess(pendingPaymentId);
    });
  };

  const staticQrSrc = resolvePreviewImageUrl(activeMethod.qrisImage);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isPending) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, isPending]);

  return (
    <div
      onClick={() => {
        if (!isPending) onClose();
      }}
      className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl bg-white rounded-2xl shadow-2xl overflow-hidden border border-slate-100 grid grid-cols-1 md:grid-cols-12 max-h-[92vh] h-auto md:h-[640px]"
      >
        {/* Left Column: Transaction Summary */}
        <div className="md:col-span-4 bg-slate-50 p-5 sm:p-6 border-b md:border-b-0 md:border-r border-slate-200 flex flex-col justify-between overflow-y-auto">
          <div className="space-y-4">
            <div>
              <button
                type="button"
                onClick={onClose}
                className="flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-800 font-semibold cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" /> Batal & Kembali
              </button>
              <h3 className="text-lg font-bold text-slate-800 mt-2">Ringkasan Tagihan</h3>
              <p className="text-xs text-slate-400 font-semibold uppercase font-mono tracking-wider">
                {order.orderType === "TAKEAWAY"
                  ? `Takeaway • #${order.orderNumber}`
                  : order.tableName
                  ? `Meja: ${order.tableName} • #${order.orderNumber}`
                  : `Order #${order.orderNumber}`}
              </p>
            </div>

            {/* Items */}
            <div className="max-h-48 md:max-h-56 overflow-y-auto space-y-2 pr-1">
              {order.items.map((item) => (
                <div key={item.id} className="flex justify-between text-xs py-1 border-b border-slate-200/50">
                  <span className="text-slate-600 line-clamp-1 flex-1 pr-2">
                    {item.name}
                    {item.variantName ? ` (${item.variantName})` : ""}{" "}
                    <strong className="text-slate-800">x{item.quantity}</strong>
                  </span>
                  <span className="font-mono text-slate-700 font-medium">
                    {formatCurrency(item.subtotal)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-3 border-t border-slate-200 pt-4 mt-4">
            <div className="space-y-1.5 text-xs text-slate-500">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span className="font-mono">{formatCurrency(order.subtotal)}</span>
              </div>
              {order.taxAmount > 0 && (
                <div className="flex justify-between">
                  <span>Pajak</span>
                  <span className="font-mono">{formatCurrency(order.taxAmount)}</span>
                </div>
              )}
              {order.serviceAmount > 0 && (
                <div className="flex justify-between">
                  <span>Service</span>
                  <span className="font-mono">{formatCurrency(order.serviceAmount)}</span>
                </div>
              )}
              {order.discountAmount > 0 && (
                <div className="flex justify-between text-emerald-600">
                  <span>Diskon</span>
                  <span className="font-mono">-{formatCurrency(order.discountAmount)}</span>
                </div>
              )}
            </div>

            <div className="flex justify-between items-center bg-blue-50/70 border border-blue-100 p-3.5 rounded-xl">
              <span className="text-xs font-bold text-blue-800">Total Tagihan</span>
              <span className="text-lg font-black text-blue-600 font-mono">
                {formatCurrency(grandTotal)}
              </span>
            </div>
          </div>
        </div>

        {/* Right Column: Payment Methods */}
        <div className="md:col-span-8 p-5 sm:p-6 flex flex-col justify-between bg-white overflow-y-auto">
          <div className="flex items-center justify-between gap-2 pb-3 mb-2 border-b border-slate-100 flex-shrink-0">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Pilih Metode Pembayaran
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup modal pembayaran"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          {/* Method Selector */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 flex-shrink-0">
            {allMethods.map((method) => {
              const mType = method.type.toUpperCase();
              const isSelected = activeMethod.id === method.id;
              const Icon =
                mType === "CASH"
                  ? Wallet
                  : mType === "BANK_TRANSFER"
                  ? Landmark
                  : mType === "QRIS" || mType === "QRIS_STATIC"
                  ? QrCode
                  : Smartphone;

              return (
                <button
                  key={method.id}
                  type="button"
                  onClick={() => handleMethodSelect(method.id)}
                  className={`flex flex-col items-center justify-center p-3 border-2 rounded-2xl transition-all cursor-pointer ${
                    isSelected
                      ? "border-blue-600 bg-blue-50/60 text-blue-700 shadow-sm"
                      : "border-slate-100 bg-slate-50 hover:border-blue-200 text-slate-500"
                  }`}
                >
                  <Icon className={`w-5 h-5 mb-1 ${isSelected ? "text-blue-600" : "text-slate-400"}`} />
                  <span className="font-bold text-[11px] tracking-wide truncate max-w-full px-1">
                    {method.name}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Payment Content */}
          {isCash ? (
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 my-3 flex-1 items-center">
              {/* Left: Input & Shortcuts */}
              <div className="sm:col-span-6 space-y-3">
                <div className="space-y-1">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wide">
                    Nominal Uang Masuk
                  </span>
                  <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-base font-extrabold text-slate-400">
                      Rp
                    </span>
                    <input
                      type="text"
                      value={cashEntered ? parseInt(cashEntered).toLocaleString("id-ID") : "0"}
                      readOnly
                      className="w-full bg-slate-100 border border-slate-200 text-xl font-black text-slate-900 pl-12 pr-4 py-3 rounded-xl outline-none select-none text-right font-mono focus:border-blue-200 focus:ring-2 focus:ring-blue-50"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wide">
                    Kembalian Kasir
                  </span>
                  <div
                    className={`p-3 rounded-xl border flex justify-between items-center ${
                      changeAmount >= 0
                        ? "bg-blue-50 border-blue-100 text-blue-600"
                        : "bg-rose-50/50 border-rose-100 text-rose-800"
                    }`}
                  >
                    <Coins className="w-4 h-4 flex-shrink-0" />
                    <span className="text-sm font-black font-mono text-right flex-1">
                      {changeAmount >= 0
                        ? formatCurrency(changeAmount)
                        : `Kurang ${formatCurrency(Math.abs(changeAmount))}`}
                    </span>
                  </div>
                </div>

                {/* Dynamic Rounded Shortcuts */}
                <div className="space-y-1.5">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wide">
                    Uang Pas & Pintasan Cepat
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {cashShortcuts.map((amt) => {
                      const isExact = amt === grandTotal;
                      const isSelected = cashAmount === amt;
                      return (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => (isExact ? handleExactAmount() : handleShortcutCash(amt))}
                          className={`py-2 px-2.5 rounded-lg border text-xs font-bold cursor-pointer transition-all text-center ${
                            isSelected
                              ? "border-blue-600 bg-blue-600 text-white shadow-sm"
                              : isExact
                              ? "border-blue-200 bg-blue-50/60 hover:bg-blue-50 text-blue-700"
                              : "border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700"
                          }`}
                        >
                          {isExact ? "Uang Pas" : formatShortRupiah(amt)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Right: Numpad */}
              <div className="sm:col-span-6 bg-slate-50 p-3 rounded-2xl border border-slate-100">
                <div className="grid grid-cols-3 gap-2">
                  {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((num) => (
                    <button
                      key={num}
                      onClick={() => handleNumPress(num)}
                      className="h-11 bg-white hover:bg-slate-100 active:bg-slate-200 text-slate-700 text-base font-bold transition-colors border border-slate-200/70 rounded-lg flex items-center justify-center cursor-pointer"
                      type="button"
                    >
                      {num}
                    </button>
                  ))}
                  <button
                    onClick={handleNumClear}
                    className="h-11 bg-white hover:bg-slate-100 text-slate-500 text-xs font-bold transition-colors border border-slate-200/70 rounded-lg flex items-center justify-center cursor-pointer"
                    type="button"
                  >
                    CLEAR
                  </button>
                  <button
                    onClick={() => handleNumPress("0")}
                    className="h-11 bg-white hover:bg-slate-100 active:bg-slate-200 text-slate-700 text-base font-bold transition-colors border border-slate-200/70 rounded-lg flex items-center justify-center cursor-pointer"
                    type="button"
                  >
                    0
                  </button>
                  <button
                    onClick={handleNumDelete}
                    className="h-11 bg-white hover:bg-slate-100 text-slate-500 text-xs font-bold transition-colors border border-slate-200/70 rounded-lg flex items-center justify-center cursor-pointer"
                    type="button"
                  >
                    DEL
                  </button>
                </div>
                <button
                  onClick={() => handleNumPress("000")}
                  className="w-full h-9 mt-2 bg-slate-200/70 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-lg cursor-pointer transition-all flex items-center justify-center"
                  type="button"
                >
                  +000 (Ribu)
                </button>
              </div>
            </div>
          ) : isQris ? (
            /* QRIS Static / Dynamic Payment View */
            <div className="my-3 flex-1 flex items-center justify-center">
              {qrUrl ? (
                <div className="flex flex-col items-center gap-3.5">
                  <div className="bg-white p-3.5 rounded-xl border border-slate-100 shadow-inner relative">
                    <img
                      src={qrUrl}
                      alt="QR Code"
                      className="w-40 h-40 object-contain rounded-xl"
                      referrerPolicy="no-referrer"
                    />
                    {qrisSimulated && (
                      <div className="absolute inset-0 bg-emerald-500/90 rounded-xl flex flex-col items-center justify-center text-white p-3">
                        <CheckCircle className="w-10 h-10 mb-1" />
                        <span className="text-[11px] font-bold text-center">PEMBAYARAN BERHASIL</span>
                      </div>
                    )}
                  </div>
                  <p className="text-2xl font-black text-slate-900 font-mono">{formatCurrency(grandTotal)}</p>

                  {isDynamicQris ? (
                    <div className="flex flex-col items-center gap-1.5">
                      <div className="flex items-center gap-2 text-slate-500">
                        {isPolling && <Loader2 className="w-4 h-4 animate-spin" />}
                        <span className="text-sm font-medium">Menunggu pembayaran pelanggan...</span>
                      </div>
                      <p className="text-slate-400 text-xs">Otomatis terkonfirmasi • Batas waktu 5 menit</p>
                    </div>
                  ) : (
                    <button
                      onClick={handleConfirmPendingQris}
                      disabled={isPending}
                      className="w-full max-w-xs bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl py-3 px-6 font-bold text-xs uppercase tracking-wider transition-all cursor-pointer disabled:opacity-50"
                      type="button"
                    >
                      {isPending ? "Memproses..." : "Konfirmasi Pembayaran Lunas"}
                    </button>
                  )}
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center w-full max-w-sm space-y-3 py-2">
                  {staticQrSrc && !imgError ? (
                    <div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-sm">
                      <img
                        src={staticQrSrc}
                        alt={activeMethod.name}
                        className="w-44 h-44 object-contain rounded-xl"
                        referrerPolicy="no-referrer"
                        onError={() => setImgError(true)}
                      />
                    </div>
                  ) : (
                    <div className="bg-slate-50 border border-slate-200 p-4 rounded-2xl flex flex-col items-center">
                      <div className="bg-white p-3.5 rounded-xl border border-slate-100 flex items-center justify-center shadow-inner">
                        <QrCode className="w-28 h-28 text-slate-800" />
                      </div>
                      <span className="text-[10px] font-bold text-slate-400 mt-2 uppercase tracking-wider">
                        {activeMethod.isDynamicGateway ? "QRIS Dinamis Otomatis" : activeMethod.name}
                      </span>
                    </div>
                  )}

                  <div className="text-center space-y-1">
                    <p className="text-slate-600 text-xs font-medium">
                      {activeMethod.isDynamicGateway
                        ? "Klik tombol di bawah untuk membuat kode QRIS dinamis"
                        : "Scan QR di atas untuk membayar"}
                    </p>
                    <p className="text-slate-900 font-black text-2xl font-mono">
                      {formatCurrency(grandTotal)}
                    </p>
                    {isBankTransfer && (activeMethod.bankName || activeMethod.accountNumber) && (
                  <div className="bg-white border border-slate-200 rounded-xl py-2.5 px-4 text-xs text-slate-700 space-y-0.5">
                    {activeMethod.bankName && (
                      <div className="font-bold text-slate-900">{activeMethod.bankName}</div>
                    )}
                    {activeMethod.accountNumber && (
                      <div className="font-mono font-semibold text-indigo-700">
                        {activeMethod.accountNumber}
                      </div>
                    )}
                    {activeMethod.accountName && (
                      <div className="text-[11px] text-slate-500">a.n. {activeMethod.accountName}</div>
                    )}
                  </div>
                )}
                {activeMethod.qrisNote && (
                      <p className="text-slate-400 text-[11px] italic max-w-xs mx-auto">
                        {activeMethod.qrisNote}
                      </p>
                    )}
                  </div>

                  {!activeMethod.isDynamicGateway && (
                    <input
                      type="text"
                      value={referenceNo}
                      onChange={(e) => setReferenceNo(e.target.value)}
                      placeholder="No. Referensi / Catatan (opsional)"
                      className="w-full px-3.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-blue-500 text-center"
                    />
                  )}
                </div>
              )}
            </div>
          ) : (
            /* BANK_TRANSFER / Non-QRIS Other Methods */
            <div className="my-3 flex-1 flex items-center justify-center">
              <div className="w-full max-w-md bg-slate-50 border border-slate-200 rounded-2xl p-5 space-y-4 text-center">
                <div className="w-12 h-12 rounded-2xl bg-indigo-100 text-indigo-600 flex items-center justify-center mx-auto">
                  {isBankTransfer ? <Landmark className="w-6 h-6" /> : <Smartphone className="w-6 h-6" />}
                </div>
                <div>
                  <h4 className="text-sm font-extrabold text-slate-900">{activeMethod.name}</h4>
                  <p className="text-xs text-slate-500 mt-1">
                    Pastikan dana masuk sebesar nominal tagihan sebelum mengonfirmasi lunas.
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl py-3 px-4">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                    Nominal Transfer
                  </span>
                  <span className="text-2xl font-black text-slate-900 font-mono">
                    {formatCurrency(grandTotal)}
                  </span>
                </div>
                {isBankTransfer && (activeMethod.bankName || activeMethod.accountNumber) && (
                  <div className="bg-white border border-slate-200 rounded-xl py-2.5 px-4 text-xs text-slate-700 space-y-0.5">
                    {activeMethod.bankName && (
                      <div className="font-bold text-slate-900">{activeMethod.bankName}</div>
                    )}
                    {activeMethod.accountNumber && (
                      <div className="font-mono font-semibold text-indigo-700">
                        {activeMethod.accountNumber}
                      </div>
                    )}
                    {activeMethod.accountName && (
                      <div className="text-[11px] text-slate-500">a.n. {activeMethod.accountName}</div>
                    )}
                  </div>
                )}
                {activeMethod.qrisNote && (
                  <p className="text-xs text-slate-600 bg-white border border-slate-200 rounded-xl p-3">
                    {activeMethod.qrisNote}
                  </p>
                )}
                <input
                  type="text"
                  value={referenceNo}
                  onChange={(e) => setReferenceNo(e.target.value)}
                  placeholder="No. Referensi / Nama Pengirim / Bank (opsional)"
                  className="w-full px-3.5 py-2.5 text-xs bg-white border border-slate-200 rounded-xl outline-none focus:border-blue-500"
                />
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 mb-2 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-xs font-medium">
              {error}
            </div>
          )}

          {/* Bottom Actions */}
          {isQris && qrUrl ? (
            <div className="flex justify-end border-t border-slate-100 pt-4 flex-shrink-0">
              <button
                onClick={onClose}
                className="w-full sm:w-auto px-6 py-3 border border-slate-200 hover:bg-slate-50 text-slate-600 text-xs font-semibold rounded-xl cursor-pointer transition-colors"
                type="button"
              >
                Batalkan & Kembali
              </button>
            </div>
          ) : (
            <div className="flex gap-3.5 border-t border-slate-100 pt-4 flex-shrink-0">
              <button
                onClick={onClose}
                className="px-6 py-3 border border-slate-200 hover:bg-slate-50 text-slate-600 text-xs font-semibold rounded-xl cursor-pointer transition-colors"
                type="button"
              >
                Batal
              </button>

              <button
                onClick={handleProcessPayment}
                disabled={isPending || (isCash && cashAmount < grandTotal)}
                className={`flex-1 py-3.5 text-xs font-bold uppercase tracking-wider text-white rounded-xl flex items-center justify-center gap-1.5 transition-all shadow-xl ${
                  (isCash && cashAmount >= grandTotal) || !isCash
                    ? "bg-emerald-600 hover:bg-emerald-700 shadow-emerald-100 cursor-pointer active:scale-95"
                    : "bg-slate-200 text-slate-400 shadow-none cursor-not-allowed"
                }`}
                type="button"
              >
                {isPending ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" /> Memproses...
                  </>
                ) : activeMethod.isDynamicGateway ? (
                  "Buat Kode QRIS Dinamis"
                ) : (
                  "Konfirmasi Pembayaran Lunas"
                )}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
