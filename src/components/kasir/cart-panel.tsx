"use client";

import { useState, useEffect, useCallback } from "react";
import { ShoppingCart, Minus, Plus, Trash2, Edit3, Send, DollarSign, X, Tag, ChevronDown, Check, Pencil } from "lucide-react";
import { getActivePromos, applyPromoByCode, applyPromoById, removePromo } from "@/actions/promo";
import { updateOrderItemNote, type PosProduct } from "@/actions/kasir";
import { emitToast } from "@/components/ui/toast-provider";
import { CustomerSelector } from "@/components/kasir/customer-selector";

type ActivePromo = {
  id: string;
  name: string;
  type: string;
  discountType: string;
  discountValue: number;
  code?: string | null;
  minOrderAmount?: number | null;
  eligible?: boolean;
};

type OrderPromo = {
  id: string;
  discountAmount: number;
  promo: {
    id: string;
    name: string;
    type: string;
  };
};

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
    productId: string;
    variantId: string | null;
    name: string;
    variantName: string | null;
    price: number;
    quantity: number;
    subtotal: number;
    notes: string | null;
    variants?: Array<{
      masterVariantId: string | null;
      masterVariantOptionId: string | null;
      groupName: string;
      optionName: string;
      priceAdjustment: number;
    }>;
    toppings: Array<{ id: string; name: string; price: number }>;
  }>;
  promos?: OrderPromo[];
  customer?: { id: string; name: string; phone: string | null } | null;
};

type CartItem = OrderWithItems["items"][number];

interface CartPanelProps {
  order: OrderWithItems | null;
  products?: PosProduct[];
  businessId: string;
  businessTaxRate: number;
  businessServiceRate: number;
  onUpdateQty: (orderItemId: string, qty: number) => void;
  onRemoveItem: (orderItemId: string) => void;
  onEditItem?: (
    orderItemId: string,
    updates: {
      variantId?: string;
      variantSelections?: Array<{ groupId: string; optionId: string }>;
      toppingIds?: string[];
      quantity: number;
      notes?: string;
    }
  ) => Promise<{ ok: boolean; error?: string }>;
  onPay: () => void;
  onSaveBill: () => void;
  onRefreshOrder: (orderId: string) => Promise<void>;
  onCancelOrder?: () => void;
  onCloseDrawer?: () => void;
  loading?: boolean;
}

const formatCurrency = (amount: number) =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    minimumFractionDigits: 0,
  }).format(amount);

export function CartPanel({
  order,
  products = [],
  businessId,
  businessTaxRate,
  businessServiceRate,
  onUpdateQty,
  onRemoveItem,
  onEditItem,
  onPay,
  onSaveBill,
  onRefreshOrder,
  onCancelOrder,
  onCloseDrawer,
  loading = false,
}: CartPanelProps) {
  const hasItems = order && order.items.length > 0;

  // Promo state
  const [voucherCode, setVoucherCode] = useState("");
  const [selectedPromoId, setSelectedPromoId] = useState("");
  const [activePromos, setActivePromos] = useState<ActivePromo[]>([]);
  const [promoLoading, setPromoLoading] = useState(false);
  const [promoMode, setPromoMode] = useState<"select" | "manual">("select");
  const [promoOpen, setPromoOpen] = useState(false);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [noteSaving, setNoteSaving] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);

  // Full item editor state (variant, topping, qty, notes)
  const [editingItem, setEditingItem] = useState<CartItem | null>(null);
  const [editVariantId, setEditVariantId] = useState<string | null>(null);
  const [editVariantOptions, setEditVariantOptions] = useState<Record<string, string>>({});
  const [editToppingIds, setEditToppingIds] = useState<string[]>([]);
  const [editQty, setEditQty] = useState(1);
  const [editNotes, setEditNotes] = useState("");
  const [editSaving, setEditSaving] = useState(false);

  useEffect(() => {
    setConfirmCancel(false);
    setEditingNoteId(null);
    setEditingItem(null);
    setPromoOpen(Boolean(order?.promos && order.promos.length > 0));
  }, [order?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!editingItem) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !editSaving) {
        setEditingItem(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [editingItem, editSaving]);

  const editingProduct = editingItem
    ? products.find((p) => p.id === editingItem.productId) ?? null
    : null;

  const handleOpenEditItem = (item: CartItem) => {
    const product = products.find((p) => p.id === item.productId);
    setEditingItem(item);
    setEditQty(item.quantity);
    setEditNotes(item.notes ?? "");
    setEditToppingIds(item.toppings.map((t) => t.id));
    setEditVariantId(item.variantId || product?.variants[0]?.id || null);

    if (product && product.variantGroups.length > 0) {
      const nextMap: Record<string, string> = {};
      for (const group of product.variantGroups) {
        const matched = item.variants?.find((v) => v.masterVariantId === group.id);
        if (matched?.masterVariantOptionId) {
          nextMap[group.id] = matched.masterVariantOptionId;
        } else if (group.options[0]?.id) {
          nextMap[group.id] = group.options[0].id;
        }
      }
      setEditVariantOptions(nextMap);
    } else {
      setEditVariantOptions({});
    }
  };

  const handleSaveEditItem = async () => {
    if (!editingItem || !onEditItem) return;
    setEditSaving(true);
    try {
      const variantSelections =
        editingProduct && editingProduct.variantGroups.length > 0
          ? Object.entries(editVariantOptions).map(([groupId, optionId]) => ({
              groupId,
              optionId,
            }))
          : undefined;

      const res = await onEditItem(editingItem.id, {
        variantId: variantSelections ? undefined : editVariantId || undefined,
        variantSelections,
        toppingIds: editToppingIds,
        quantity: editQty,
        notes: editNotes,
      });
      if (res.ok) {
        emitToast({ title: "Item pesanan diperbarui", tone: "success" });
        setEditingItem(null);
      } else {
        emitToast({ title: res.error ?? "Gagal memperbarui item", tone: "error" });
      }
    } catch {
      emitToast({ title: "Gagal memperbarui item", tone: "error" });
    } finally {
      setEditSaving(false);
    }
  };

  const getEditUnitPrice = () => {
    if (!editingItem) return 0;
    if (!editingProduct) return editingItem.price;
    let base = editingProduct.basePrice;
    if (editingProduct.variantGroups.length > 0) {
      base += editingProduct.variantGroups.reduce((sum, group) => {
        const opt = group.options.find((o) => o.id === editVariantOptions[group.id]);
        return sum + (opt?.priceAdjustment ?? 0);
      }, 0);
    } else if (editVariantId) {
      const variant = editingProduct.variants.find((v) => v.id === editVariantId);
      base += variant?.priceAdjustment ?? 0;
    }
    const toppingSum = editToppingIds.reduce((sum, tid) => {
      const t = editingProduct.toppings.find((top) => top.id === tid);
      return sum + (t?.price ?? 0);
    }, 0);
    return base + toppingSum;
  };

  const handleStartEditNote = (itemId: string, currentNote: string | null) => {
    setEditingNoteId(itemId);
    setNoteDraft(currentNote ?? "");
  };

  const handleSaveNote = async (itemId: string) => {
    if (!order) return;
    setNoteSaving(true);
    try {
      const res = await updateOrderItemNote(itemId, noteDraft);
      if (res.ok) {
        emitToast({ title: "Catatan item disimpan", tone: "success" });
        setEditingNoteId(null);
        await onRefreshOrder(order.id);
      } else {
        emitToast({ title: res.error ?? "Gagal menyimpan catatan", tone: "error" });
      }
    } catch {
      emitToast({ title: "Gagal menyimpan catatan", tone: "error" });
    } finally {
      setNoteSaving(false);
    }
  };

  const fetchActivePromos = useCallback(async () => {
    if (!businessId || !order) return;
    try {
      const promos = (await getActivePromos(businessId, order.subtotal)) as ActivePromo[];
      setActivePromos(promos);
    } catch {
      // silently ignore
    }
  }, [businessId, order?.subtotal]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (order?.id) {
      fetchActivePromos();
    }
  }, [order?.id, order?.subtotal, fetchActivePromos]);

  const handleApplyVoucher = async () => {
    if (!order || !voucherCode.trim()) return;
    setPromoLoading(true);
    try {
      const result = await applyPromoByCode(order.id, voucherCode.trim());
      if (result.ok) {
        emitToast({ title: `Promo "${result.promoName}" diterapkan`, tone: "success" });
        setVoucherCode("");
        await onRefreshOrder(order.id);
        await fetchActivePromos();
      } else {
        emitToast({ title: result.error ?? "Gagal menerapkan promo", tone: "error" });
      }
    } catch {
      emitToast({ title: "Terjadi kesalahan", tone: "error" });
    } finally {
      setPromoLoading(false);
    }
  };

  const handleApplyPromoById = async () => {
    if (!order || !selectedPromoId) return;
    setPromoLoading(true);
    try {
      const result = await applyPromoById(order.id, selectedPromoId);
      if (result.ok) {
        emitToast({ title: `Promo "${result.promoName}" diterapkan`, tone: "success" });
        setSelectedPromoId("");
        await onRefreshOrder(order.id);
        await fetchActivePromos();
      } else {
        emitToast({ title: result.error ?? "Gagal menerapkan promo", tone: "error" });
      }
    } catch {
      emitToast({ title: "Terjadi kesalahan", tone: "error" });
    } finally {
      setPromoLoading(false);
    }
  };

  const handleRemovePromo = async (promoId: string) => {
    if (!order) return;
    setPromoLoading(true);
    try {
      const result = await removePromo(order.id, promoId);
      if (result.ok) {
        emitToast({ title: "Promo dihapus", tone: "info" });
        await onRefreshOrder(order.id);
        await fetchActivePromos();
      } else {
        emitToast({ title: result.error ?? "Gagal menghapus promo", tone: "error" });
      }
    } catch {
      emitToast({ title: "Terjadi kesalahan", tone: "error" });
    } finally {
      setPromoLoading(false);
    }
  };

  const handleApplyUnifiedPromo = async () => {
    if (promoMode === "manual") {
      await handleApplyVoucher();
    } else {
      await handleApplyPromoById();
    }
  };

  const appliedPromoIds = new Set((order?.promos ?? []).map((op) => op.promo.id));
  const availablePromos = activePromos.filter((p) => !appliedPromoIds.has(p.id));

  return (
    <div className="w-full h-full bg-white border-l border-slate-200 shadow-xl flex flex-col justify-between overflow-hidden">
      {/* Header */}
      <div className="p-4 lg:p-4 border-b border-slate-100 flex justify-between items-center gap-2 flex-shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-extrabold text-slate-900">Pesanan Aktif</h2>
            {order && hasItems && (
              <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[10px] font-bold">
                {order.items.reduce((sum, i) => sum + i.quantity, 0)} item
              </span>
            )}
          </div>
          {order ? (
            <p className="text-xs text-blue-600 font-bold uppercase tracking-wider truncate">
              {order.orderType === "TAKEAWAY"
                ? `Takeaway • #${order.orderNumber}`
                : order.tableName
                ? `Meja: ${order.tableName} • #${order.orderNumber}`
                : `Order #${order.orderNumber}`}
            </p>
          ) : (
            <p className="text-xs text-slate-400">Pilih meja di sebelah kiri</p>
          )}
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          {order && onCancelOrder && (
            confirmCancel ? (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    setConfirmCancel(false);
                    onCancelOrder();
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold transition-colors cursor-pointer"
                >
                  Ya, Batal
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmCancel(false)}
                  className="px-2 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-[11px] font-semibold transition-colors cursor-pointer"
                >
                  Tidak
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={loading}
                onClick={() => setConfirmCancel(true)}
                className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-200 transition-colors cursor-pointer"
                title="Batalkan Pesanan"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )
          )}
          {onCloseDrawer && (
            <button
              type="button"
              onClick={onCloseDrawer}
              className="lg:hidden p-2 rounded-lg text-slate-500 hover:bg-slate-100 transition-colors cursor-pointer"
              aria-label="Tutup keranjang"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Customer Selector */}
      {order && hasItems && (
        <div className="px-5 py-3 bg-slate-50/80 border-b border-slate-200/60 flex-shrink-0">
          <CustomerSelector
            businessId={businessId}
            orderId={order.id}
            currentCustomer={order.customer}
            onCustomerChange={() => onRefreshOrder(order.id)}
          />
        </div>
      )}

      {/* Main Body — Items List */}
      <div className="flex-1 overflow-y-auto p-4 bg-slate-50/50">
        {!order ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-6 text-slate-400">
            <div className="w-16 h-16 rounded-2xl bg-slate-100 flex items-center justify-center mb-4">
              <ShoppingCart className="w-8 h-8 text-slate-300 stroke-1" />
            </div>
            <h3 className="text-sm font-bold text-slate-700">Meja Belum Dipilih</h3>
            <p className="text-xs text-slate-400 mt-1.5 max-w-[200px] mx-auto leading-relaxed">
              Silakan pilih salah satu meja pada denah di samping kiri untuk mengelola pesanan.
            </p>
          </div>
        ) : !hasItems ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-6 text-slate-400">
            <div className="w-16 h-16 rounded-2xl bg-emerald-50 flex items-center justify-center mb-4">
              <ShoppingCart className="w-8 h-8 text-emerald-500/80 stroke-1" />
            </div>
            <h3 className="text-sm font-bold text-slate-700">Keranjang Kosong</h3>
            <p className="text-xs text-slate-400 mt-1.5 max-w-[200px] mx-auto leading-relaxed">
              Pilih menu makanan, minuman, atau dessert di katalog sebelah kiri untuk ditambahkan ke keranjang.
            </p>
          </div>
        ) : (
          <div className="space-y-3.5">
            {order.items.map((item) => (
              <div
                key={item.id}
                className="bg-white rounded-xl p-3 border border-slate-200/80 shadow-sm flex flex-col gap-2 relative group"
              >
                {/* Name and Price */}
                <div className="flex justify-between items-start gap-2">
                  <div className="min-w-0 flex-1 pr-2">
                    <h4 className="text-xs font-bold text-slate-800 leading-tight">
                      {item.name}
                    </h4>
                    {(item.variantName || item.toppings.length > 0) && (
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        {item.variantName && (
                          <span className="inline-block px-1.5 py-0.5 rounded bg-blue-50 border border-blue-100 text-blue-700 text-[10px] font-semibold">
                            {item.variantName}
                          </span>
                        )}
                        {item.toppings.length > 0 && (
                          <span className="text-[10px] text-slate-500">
                            + {item.toppings.map((t) => t.name).join(", ")}
                          </span>
                        )}
                      </div>
                    )}
                    <div className="mt-0.5 text-[10px] text-slate-400 font-mono">
                      {formatCurrency(item.price)} / pcs
                    </div>
                  </div>

                  {/* Quantity controls (always responsive, optimistic UI) */}
                  <div className="flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-lg p-0.5 shrink-0">
                    <button
                      onClick={() => onUpdateQty(item.id, item.quantity - 1)}
                      className="w-7 h-7 rounded-md hover:bg-white active:bg-slate-200 text-slate-600 hover:text-slate-900 flex items-center justify-center transition-colors cursor-pointer select-none"
                      type="button"
                      aria-label="Kurangi jumlah"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-xs font-bold font-mono text-slate-800 w-6 text-center select-none">
                      {item.quantity}
                    </span>
                    <button
                      onClick={() => onUpdateQty(item.id, item.quantity + 1)}
                      className="w-7 h-7 rounded-md hover:bg-white active:bg-slate-200 text-slate-600 hover:text-slate-900 flex items-center justify-center transition-colors cursor-pointer select-none"
                      type="button"
                      aria-label="Tambah jumlah"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Notes, Subtotal & Visible Edit/Delete Actions */}
                <div className="border-t border-slate-100 pt-2 text-[10px] space-y-2">
                  {editingNoteId === item.id ? (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value.slice(0, 160))}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleSaveNote(item.id);
                          if (e.key === "Escape") setEditingNoteId(null);
                        }}
                        placeholder="Catatan item (pedas, tanpa es, dll)..."
                        maxLength={160}
                        disabled={noteSaving}
                        autoFocus
                        className="flex-1 bg-slate-50 border border-blue-300 rounded-lg px-2 py-1 text-[11px] text-slate-800 outline-none focus:bg-white"
                      />
                      <button
                        type="button"
                        disabled={noteSaving}
                        onClick={() => handleSaveNote(item.id)}
                        className="p-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white cursor-pointer disabled:opacity-50"
                        title="Simpan catatan"
                      >
                        <Check className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingNoteId(null)}
                        className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-500 cursor-pointer"
                        title="Batal"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => handleStartEditNote(item.id, item.notes)}
                        className="flex-1 min-w-0 flex items-center gap-1.5 text-left group/note cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3 text-slate-400 group-hover/note:text-blue-600 shrink-0" />
                        {item.notes ? (
                          <span className="text-amber-700 italic bg-amber-50 px-2 py-0.5 rounded border border-amber-100 truncate">
                            {item.notes}
                          </span>
                        ) : (
                          <span className="text-slate-400 group-hover/note:text-blue-600">
                            Tambah catatan...
                          </span>
                        )}
                      </button>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-xs font-bold text-slate-900 font-mono mr-1">
                          {formatCurrency(item.subtotal)}
                        </span>
                        {onEditItem && (
                          <button
                            onClick={() => handleOpenEditItem(item)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-blue-50 active:bg-blue-100 text-slate-600 hover:text-blue-600 border border-slate-200/80 text-[10px] font-semibold transition-colors cursor-pointer"
                            type="button"
                            title="Edit item"
                          >
                            <Pencil className="w-3 h-3" />
                            <span>Edit</span>
                          </button>
                        )}
                        <button
                          onClick={() => onRemoveItem(item.id)}
                          className="inline-flex items-center justify-center p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 active:bg-rose-200 text-rose-600 border border-rose-200/80 transition-colors cursor-pointer"
                          type="button"
                          title="Hapus item"
                          aria-label={`Hapus ${item.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Bottom Summary & Actions */}
      {order && (
        <div className="bg-white border-t border-slate-200 p-3.5 space-y-2.5 flex-shrink-0 shadow-[0_-5px_15px_-5px_rgba(0,0,0,0.05)]">
          {hasItems && (
            <>
              {/* Promo Section (Collapsible to maximize Cart Item space) */}
              <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-100">
                <button
                  type="button"
                  onClick={() => setPromoOpen((v) => !v)}
                  className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-1.5">
                    <Tag className="w-3.5 h-3.5 text-slate-400" />
                    <span className="text-slate-600 text-[11px] font-bold">
                      Promo & Diskon
                    </span>
                    {(order.promos ?? []).length > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 text-[10px] font-bold">
                        {order.promos!.length} aktif
                      </span>
                    )}
                  </div>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                      promoOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>

                {promoOpen && (
                  <div className="mt-2 pt-2 border-t border-slate-200/60 space-y-2">
                    {/* Applied promos */}
                    {(order.promos ?? []).length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {order.promos!.map((op) => (
                          <div
                            key={op.id}
                            className="flex items-center gap-1 bg-emerald-50 border border-emerald-200 rounded-lg px-2 py-1"
                          >
                            <span className="text-emerald-700 text-[10px] font-medium">{op.promo.name}</span>
                            <span className="text-emerald-600 text-[10px]">
                              -{formatCurrency(op.discountAmount)}
                            </span>
                            <button
                              onClick={() => handleRemovePromo(op.promo.id)}
                              disabled={promoLoading}
                              className="text-emerald-500 hover:text-rose-500 transition-colors ml-0.5 cursor-pointer"
                              type="button"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Mode Tabs + Unified Promo Input */}
                    <div className="grid grid-cols-2 gap-1 bg-slate-200/70 p-0.5 rounded-lg">
                      <button
                        type="button"
                        onClick={() => setPromoMode("select")}
                        className={`py-1 px-2 rounded-md text-[11px] font-semibold transition-all cursor-pointer ${
                          promoMode === "select"
                            ? "bg-white text-slate-800 shadow-xs"
                            : "text-slate-500 hover:text-slate-700"
                        }`}
                      >
                        Daftar Promo
                      </button>
                      <button
                        type="button"
                        onClick={() => setPromoMode("manual")}
                        className={`py-1 px-2 rounded-md text-[11px] font-semibold transition-all cursor-pointer ${
                          promoMode === "manual"
                            ? "bg-white text-slate-800 shadow-xs"
                            : "text-slate-500 hover:text-slate-700"
                        }`}
                      >
                        Kode Voucher
                      </button>
                    </div>

                    <div className="flex gap-1.5">
                      <div className="flex-1 relative">
                        {promoMode === "manual" ? (
                          <div className="relative flex items-center">
                            <input
                              type="text"
                              value={voucherCode}
                              onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  void handleApplyUnifiedPromo();
                                }
                              }}
                              placeholder="Ketik kode voucher..."
                              disabled={promoLoading || !order}
                              className="w-full bg-white border border-slate-200 rounded-lg pl-2.5 pr-8 py-1.5 text-slate-800 text-xs placeholder-slate-400 focus:outline-none focus:border-blue-400 disabled:opacity-50"
                            />
                            {voucherCode && (
                              <button
                                onClick={() => setVoucherCode("")}
                                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
                                title="Bersihkan kode"
                                type="button"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        ) : (
                          <div className="relative">
                            <select
                              value={selectedPromoId}
                              onChange={(e) => {
                                if (e.target.value === "MANUAL") {
                                  setPromoMode("manual");
                                  setSelectedPromoId("");
                                } else {
                                  setSelectedPromoId(e.target.value);
                                }
                              }}
                              disabled={promoLoading || !order}
                              className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 pr-7 text-slate-800 text-xs appearance-none focus:outline-none focus:border-blue-400 disabled:opacity-50 cursor-pointer"
                            >
                              <option value="">
                                {availablePromos.some((p) => p.eligible !== false)
                                  ? "Pilih promo tersedia..."
                                  : "Belum ada promo memenuhi syarat"}
                              </option>
                              {availablePromos.map((p) => {
                                const discLabel =
                                  p.discountType === "PERCENTAGE"
                                    ? `${p.discountValue}%`
                                    : formatCurrency(p.discountValue);
                                const isEligible = p.eligible !== false;
                                return (
                                  <option key={p.id} value={p.id} disabled={!isEligible}>
                                    {p.name} (-{discLabel})
                                    {p.code ? ` [${p.code}]` : ""}
                                    {!isEligible && p.minOrderAmount
                                      ? ` • Min. ${formatCurrency(p.minOrderAmount)}`
                                      : ""}
                                  </option>
                                );
                              })}
                              <option value="MANUAL">+ Input kode voucher manual...</option>
                            </select>
                            <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
                          </div>
                        )}
                      </div>
                      <button
                        onClick={() => void handleApplyUnifiedPromo()}
                        disabled={
                          promoLoading ||
                          !order ||
                          (promoMode === "manual" ? !voucherCode.trim() : !selectedPromoId)
                        }
                        className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-medium transition-all cursor-pointer active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
                        type="button"
                      >
                        {promoLoading ? "..." : "Terapkan"}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Prices Breakdown */}
              <div className="space-y-1 text-xs text-slate-600 border-b border-slate-100 pb-2">
                <div className="flex justify-between items-center">
                  <span>Subtotal</span>
                  <span className="font-mono text-slate-700">{formatCurrency(order.subtotal)}</span>
                </div>
                {businessTaxRate > 0 && (
                  <div className="flex justify-between items-center text-[11px] text-slate-500">
                    <span>Pajak ({businessTaxRate}%)</span>
                    <span className="font-mono">{formatCurrency(order.taxAmount)}</span>
                  </div>
                )}
                {businessServiceRate > 0 && (
                  <div className="flex justify-between items-center text-[11px] text-slate-500">
                    <span>Service ({businessServiceRate}%)</span>
                    <span className="font-mono">{formatCurrency(order.serviceAmount)}</span>
                  </div>
                )}
                {order.discountAmount > 0 && (
                  <div className="flex justify-between items-center text-[11px] text-emerald-600">
                    <span>Diskon</span>
                    <span className="font-mono">-{formatCurrency(order.discountAmount)}</span>
                  </div>
                )}
              </div>
            </>
          )}

          {/* Grand Total */}
          <div className="flex justify-between items-center">
            <span className="text-xs font-bold text-slate-700">Total Pembayaran</span>
            <span className="text-2xl font-black text-blue-600 font-mono">
              {formatCurrency(hasItems ? order.totalAmount : 0)}
            </span>
          </div>

          {/* Action Buttons */}
          <div className="flex gap-2.5 pt-1">
            <button
              onClick={onSaveBill}
              disabled={!hasItems || loading}
              className={`flex-1 py-3 text-xs font-semibold rounded-xl border flex items-center justify-center gap-1.5 transition-all ${
                hasItems
                  ? "bg-slate-50 border-slate-250 text-slate-700 hover:bg-slate-100 cursor-pointer active:scale-95"
                  : "bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed"
              }`}
              type="button"
            >
              <Send className="w-3.5 h-3.5 text-slate-500" /> Kirim / Simpan
            </button>

            <button
              onClick={onPay}
              disabled={!hasItems || loading}
              className={`flex-1 py-3 text-xs font-bold rounded-xl text-white flex items-center justify-center gap-1.5 transition-all shadow-xl ${
                hasItems
                  ? "bg-blue-600 hover:bg-blue-700 shadow-blue-200 cursor-pointer active:scale-95"
                  : "bg-slate-200 text-slate-400 cursor-not-allowed"
              }`}
              type="button"
            >
              <DollarSign className="w-3.5 h-3.5" /> Bayar Sekarang
            </button>
          </div>
        </div>
      )}

      {/* Edit Item Modal */}
      {editingItem && (
        <div
          onClick={() => {
            if (!editSaving) setEditingItem(null);
          }}
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[60] flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-2xl p-6 w-full max-w-md max-h-[90vh] overflow-y-auto shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-800">
                  Edit {editingItem.name}
                </h3>
                <p className="text-xs text-slate-500">
                  Ubah varian, topping, jumlah, atau catatan pesanan
                </p>
              </div>
              <button
                type="button"
                disabled={editSaving}
                onClick={() => setEditingItem(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                aria-label="Tutup modal edit item"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Master Variant Groups */}
            {editingProduct && editingProduct.variantGroups.length > 0 && (
              <div className="space-y-3">
                <label className="block text-slate-600 text-xs font-semibold uppercase tracking-wide">
                  Varian
                </label>
                {editingProduct.variantGroups.map((group) => (
                  <div key={group.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-800">{group.name}</span>
                      {group.isRequired && (
                        <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-700">
                          Wajib
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {group.options.map((opt) => {
                        const active = editVariantOptions[group.id] === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              setEditVariantOptions((curr) => ({ ...curr, [group.id]: opt.id }))
                            }
                            className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                              active
                                ? "border-blue-600 bg-blue-600 text-white"
                                : "border-slate-200 bg-white text-slate-600 hover:border-blue-300"
                            }`}
                          >
                            {opt.name}
                            {opt.priceAdjustment > 0
                              ? ` +${formatCurrency(opt.priceAdjustment)}`
                              : ""}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Legacy Variants */}
            {editingProduct &&
              editingProduct.variantGroups.length === 0 &&
              editingProduct.variants.length > 0 && (
                <div className="space-y-2">
                  <label className="block text-slate-600 text-xs font-semibold uppercase tracking-wide">
                    Pilih Varian
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {editingProduct.variants.map((v) => {
                      const active = editVariantId === v.id;
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => setEditVariantId(v.id)}
                          className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                            active
                              ? "border-blue-600 bg-blue-600 text-white"
                              : "border-slate-200 bg-slate-50 text-slate-600 hover:border-blue-300"
                          }`}
                        >
                          {v.name}
                          {v.priceAdjustment > 0 ? ` +${formatCurrency(v.priceAdjustment)}` : ""}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

            {/* Toppings */}
            {editingProduct && editingProduct.toppings.length > 0 && (
              <div className="space-y-2">
                <label className="block text-slate-600 text-xs font-semibold uppercase tracking-wide">
                  Pilih Topping
                </label>
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {editingProduct.toppings.map((topping) => {
                    const checked = editToppingIds.includes(topping.id);
                    return (
                      <label
                        key={topping.id}
                        className={`flex items-center justify-between p-2.5 rounded-xl border cursor-pointer transition-colors ${
                          checked
                            ? "bg-blue-50/70 border-blue-500"
                            : "bg-slate-50 border-slate-200 hover:border-blue-200"
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setEditToppingIds((prev) =>
                                prev.includes(topping.id)
                                  ? prev.filter((id) => id !== topping.id)
                                  : [...prev, topping.id]
                              )
                            }
                            className="w-4 h-4 rounded border-slate-300 text-blue-600"
                          />
                          <span className="text-xs font-semibold text-slate-800">
                            {topping.name}
                          </span>
                        </div>
                        <span className="text-xs font-mono font-semibold text-blue-600">
                          +{formatCurrency(topping.price)}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Quantity */}
            <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
              <span className="text-xs font-semibold text-slate-700">Jumlah</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditQty((q) => Math.max(1, q - 1))}
                  className="w-8 h-8 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="w-8 text-center text-sm font-bold font-mono text-slate-900">
                  {editQty}
                </span>
                <button
                  type="button"
                  onClick={() => setEditQty((q) => q + 1)}
                  className="w-8 h-8 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Notes */}
            <div className="space-y-1.5">
              <label className="block text-slate-600 text-xs font-semibold uppercase tracking-wide">
                Catatan Item
              </label>
              <input
                type="text"
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value.slice(0, 160))}
                placeholder="Catatan (opsional, mis. less sugar, tanpa es)..."
                maxLength={160}
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:border-blue-400"
              />
            </div>

            {/* Footer Total & Actions */}
            <div className="border-t border-slate-200 pt-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">Subtotal Item</span>
                <span className="text-lg font-black font-mono text-slate-900">
                  {formatCurrency(getEditUnitPrice() * editQty)}
                </span>
              </div>
              <div className="flex gap-2.5">
                <button
                  type="button"
                  disabled={editSaving}
                  onClick={() => setEditingItem(null)}
                  className="px-5 py-2.5 border border-slate-200 hover:bg-slate-50 text-slate-600 font-semibold text-xs rounded-xl transition-colors cursor-pointer disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={editSaving}
                  onClick={() => void handleSaveEditItem()}
                  className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl transition-all cursor-pointer disabled:opacity-50"
                >
                  {editSaving ? "Menyimpan..." : "Simpan Perubahan"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
