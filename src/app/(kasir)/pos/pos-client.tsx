"use client";
import { useState, useTransition, useCallback, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ShieldCheck, ArrowRight, ArrowLeft, LogOut, AlertTriangle, ShoppingCart } from "lucide-react";
import { clearKasirSessionCookies } from "@/actions/auth";
import { signOutKasirPublic } from "@/actions/kasir-public";
import { KasirNavbar } from "@/components/kasir/kasir-navbar";
import { ShiftModal } from "@/components/kasir/shift-modal";
import { TableSelection } from "@/components/kasir/table-selection";
import { ProductCatalog } from "@/components/kasir/product-catalog";
import { CartPanel } from "@/components/kasir/cart-panel";
import { PaymentModal } from "@/components/kasir/payment-modal";
import { ReceiptModal } from "@/components/kasir/receipt-modal";
import { LaporanPanel } from "@/components/kasir/laporan-panel";
import { PosExpensesPanel } from "@/components/kasir/pos-expenses-panel";
import { emitToast } from "@/components/ui/toast-provider";
import {
  getOrCreateDraftOrder,
  addOrderItem,
  updateOrderItem,
  updateOrderItemQty,
  removeOrderItem,
  getOrderWithItems,
  getShiftSummary,
  getTableStatuses,
  getHeldOrders,
  cancelDraftOrder,
  getPosProducts,
  getOrderForReceipt,
  type PosProduct,
  type ShiftSummary,
  type HeldOrderSummary,
  type PosExpenseItem,
} from "@/actions/kasir";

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
  promos?: Array<{
    id: string;
    discountAmount: number;
    promo: {
      id: string;
      name: string;
      type: string;
    };
  }>;
  customer?: { id: string; name: string; phone: string | null } | null;
};

interface TableStatusProp {
  tableId: string;
  tableName: string;
  status: "AVAILABLE" | "OCCUPIED" | "BILL_REQUESTED";
  orderId?: string | null;
  orderNumber?: string | null;
  totalAmount?: number;
  itemCount?: number;
}

interface PosClientProps {
  kasirName: string;
  outletName: string;
  businessName: string;
  businessAddress?: string | null;
  businessPhone?: string | null;
  businessLogo?: string | null;
  autoPrintReceipt?: boolean;
  employeeId: string;
  outletId: string;
  businessId: string;
  isSessionMode?: boolean;
  activeSession: { id: string; openedAt: Date } | null;
  tables: Array<{ id: string; name: string; capacity: number }>;
  tableStatuses: TableStatusProp[];
  initialHeldOrders: HeldOrderSummary[];
  products: PosProduct[];
  categories: Array<{ id: string; name: string }>;
  businessTaxRate: number;
  businessServiceRate: number;
  paymentMethods: Array<{
    id: string;
    type: string;
    name: string;
    qrisImage?: string | null;
    qrisNote?: string | null;
    bankName?: string | null;
    accountNumber?: string | null;
    accountName?: string | null;
    isDynamicGateway?: boolean;
  }>;
  receiptSettings?: {
    header1?: string | null;
    header2?: string | null;
    header3?: string | null;
    footer?: string | null;
    showLogo?: boolean;
    showAddress?: boolean;
    showPhone?: boolean;
    showKasir?: boolean;
    thankYou?: string | null;
  } | null;
  initialExpenses: PosExpenseItem[];
  initialExpenseTotal: number;
  todayKey: string;
}

type ReceiptDataBundle = NonNullable<Awaited<ReturnType<typeof getOrderForReceipt>>>;

function toJakartaDateKey(dateValue: Date | string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(dateValue));
}

const formatCompactRp = (val: number) =>
  new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", minimumFractionDigits: 0 }).format(val);

export function PosClient({
  kasirName,
  outletName,
  businessName,
  businessAddress,
  businessPhone,
  businessLogo,
  autoPrintReceipt = false,
  employeeId,
  outletId,
  businessId,
  isSessionMode = false,
  activeSession,
  tables,
  tableStatuses,
  initialHeldOrders,
  products,
  categories,
  businessTaxRate,
  businessServiceRate,
  paymentMethods,
  receiptSettings,
  initialExpenses,
  initialExpenseTotal,
  todayKey,
}: PosClientProps) {
  const router = useRouter();

  // Session & View states
  const [activeTab, setActiveTab] = useState<"pos" | "history" | "expenses">("pos");
  const [showShiftModal, setShowShiftModal] = useState(!activeSession);
  const [shiftModalMode, setShiftModalMode] = useState<"open" | "close">("open");
  const [sessionId, setSessionId] = useState<string | null>(activeSession?.id || null);
  const [sessionOpenedAt, setSessionOpenedAt] = useState<Date | null>(
    activeSession?.openedAt || null
  );
  const [shiftSummary, setShiftSummary] = useState<ShiftSummary | null>(null);

  // Live floor, held orders & catalog state
  const [tableStatusesState, setTableStatusesState] = useState<TableStatusProp[]>(tableStatuses);
  const [heldOrdersState, setHeldOrdersState] = useState<HeldOrderSummary[]>(initialHeldOrders);
  const [productsState, setProductsState] = useState<PosProduct[]>(products);
  const [todayExpenseTotal, setTodayExpenseTotal] = useState<number>(initialExpenseTotal);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  // POS flow states — matching pos-kasir-f&b App.tsx flow
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [currentOrderId, setCurrentOrderId] = useState<string | null>(null);
  const [currentOrder, setCurrentOrder] = useState<OrderWithItems | null>(null);

  // Payment & Receipt modals
  const [showPayModal, setShowPayModal] = useState(false);
  const [showReceiptModal, setShowReceiptModal] = useState(false);
  const [reprintBundle, setReprintBundle] = useState<ReceiptDataBundle | null>(null);
  const [lastPayment, setLastPayment] = useState<{
    id: string;
    method: string;
    totalAmount: number;
    cashEntered?: number | null;
    changeAmount?: number | null;
    paidAt: Date | string;
  } | null>(null);

  const [isPending, startTransition] = useTransition();
  const pendingQtyRef = useRef<Map<string, number>>(new Map());
  const qtyTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const applyClientTotals = useCallback(
    (order: OrderWithItems, nextItems: OrderWithItems["items"]): OrderWithItems => {
      const subtotal = nextItems.reduce((sum, item) => sum + item.subtotal, 0);
      const taxAmount = Math.round(subtotal * (businessTaxRate / 100));
      const serviceAmount = Math.round(subtotal * (businessServiceRate / 100));
      const totalAmount = Math.max(0, subtotal + taxAmount + serviceAmount - order.discountAmount);
      return {
        ...order,
        items: nextItems,
        subtotal,
        taxAmount,
        serviceAmount,
        totalAmount,
      };
    },
    [businessTaxRate, businessServiceRate]
  );

  const flushPendingQtyUpdates = useCallback(async () => {
    const entries = Array.from(pendingQtyRef.current.entries());
    if (entries.length === 0) return;

    for (const [itemId] of entries) {
      const timer = qtyTimersRef.current.get(itemId);
      if (timer) {
        clearTimeout(timer);
        qtyTimersRef.current.delete(itemId);
      }
      pendingQtyRef.current.delete(itemId);
    }

    await Promise.all(
      entries.map(async ([itemId, targetQty]) => {
        const res = await updateOrderItemQty(itemId, targetQty);
        if (!res.ok) {
          emitToast({ title: res.error || "Gagal memperbarui jumlah item", tone: "error" });
        }
      })
    );
  }, []);

  const shiftDateKey = sessionOpenedAt ? toJakartaDateKey(sessionOpenedAt) : todayKey;
  const isOverdueShift = Boolean(sessionId && sessionOpenedAt && shiftDateKey < todayKey);

  // ─── Refresh Live Table Floor & Held Orders ───
  const refreshFloorState = useCallback(
    async (alsoProducts = false) => {
      try {
        const [nextStatuses, nextHeld, nextProducts] = await Promise.all([
          getTableStatuses(outletId),
          getHeldOrders(outletId),
          alsoProducts ? getPosProducts(businessId, outletId) : Promise.resolve(null),
        ]);
        setTableStatusesState(nextStatuses);
        setHeldOrdersState(nextHeld);
        if (nextProducts) {
          setProductsState(nextProducts);
        }
      } catch {
        // ignore transient refresh failure
      }
    },
    [businessId, outletId]
  );

  // ─── Refresh Order ───
  const refreshOrder = useCallback(
    async (orderId: string) => {
      const order = await getOrderWithItems(orderId);
      if (order) {
        const tableStatus = tableStatusesState.find((ts) => ts.tableId === (order.tableId || ""));
        setCurrentOrder({
          id: order.id,
          orderNumber: order.orderNumber,
          tableId: order.tableId,
          tableName: tableStatus?.tableName ?? tables.find((t) => t.id === order.tableId)?.name,
          orderType: order.orderType,
          subtotal: order.subtotal,
          taxAmount: order.taxAmount,
          serviceAmount: order.serviceAmount,
          discountAmount: order.discountAmount,
          totalAmount: order.totalAmount,
          items: order.items.map((item) => ({
            id: item.id,
            productId: item.productId,
            variantId: item.variantId,
            name: item.name,
            variantName: item.variantName,
            price: item.price,
            quantity: item.quantity,
            subtotal: item.subtotal,
            notes: item.notes,
            variants: item.variants?.map((v) => ({
              masterVariantId: v.masterVariantId,
              masterVariantOptionId: v.masterVariantOptionId,
              groupName: v.groupName,
              optionName: v.optionName,
              priceAdjustment: v.priceAdjustment,
            })),
            toppings: item.toppings.map((t) => ({
              id: t.toppingId,
              name: t.name,
              price: t.price,
            })),
          })),
          promos: order.promos?.map((op) => ({
            id: op.id,
            discountAmount: op.discountAmount,
            promo: {
              id: op.promo.id,
              name: op.promo.name,
              type: op.promo.type,
            },
          })),
          customer: order.customer,
        });
      }
    },
    [tableStatusesState, tables]
  );

  // ─── Table Selection ───
  const handleSelectTable = useCallback(
    (tableId: string | "takeaway") => {
      if (!sessionId) {
        emitToast({ title: "Buka shift terlebih dahulu", tone: "info" });
        return;
      }
      setSelectedTableId(tableId);

      startTransition(async () => {
        const result = await getOrCreateDraftOrder({
          businessId,
          outletId,
          employeeId,
          sessionId,
          tableId: tableId === "takeaway" ? undefined : tableId,
          orderType: tableId === "takeaway" ? "TAKEAWAY" : "DINE_IN",
        });

        if (result.order) {
          const order = result.order as { id: string };
          setCurrentOrderId(order.id);
          await refreshOrder(order.id);
          await refreshFloorState();
        } else if (result.error) {
          emitToast({ title: result.error, tone: "error" });
        }
      });
    },
    [sessionId, businessId, outletId, employeeId, refreshOrder, refreshFloorState]
  );

  // ─── Resume / Cancel Held Order ───
  const handleResumeHeldOrder = useCallback(
    (held: HeldOrderSummary) => {
      if (!sessionId) {
        emitToast({ title: "Buka shift terlebih dahulu", tone: "info" });
        return;
      }
      setSelectedTableId(held.tableId ?? "takeaway");
      setCurrentOrderId(held.id);
      startTransition(async () => {
        await refreshOrder(held.id);
      });
    },
    [sessionId, refreshOrder]
  );

  const handleCancelHeldOrder = useCallback(
    (orderId: string) => {
      startTransition(async () => {
        const res = await cancelDraftOrder(orderId);
        if (res.ok) {
          emitToast({ title: "Pesanan tertahan dibatalkan", tone: "info" });
          if (currentOrderId === orderId) {
            setSelectedTableId(null);
            setCurrentOrderId(null);
            setCurrentOrder(null);
          }
          await refreshFloorState();
        } else {
          emitToast({ title: res.error ?? "Gagal membatalkan pesanan", tone: "error" });
        }
      });
    },
    [currentOrderId, refreshFloorState]
  );

  const handleCancelActiveOrder = useCallback(() => {
    if (!currentOrderId) return;
    startTransition(async () => {
      const res = await cancelDraftOrder(currentOrderId);
      if (res.ok) {
        emitToast({ title: "Pesanan dibatalkan", tone: "info" });
        setSelectedTableId(null);
        setCurrentOrderId(null);
        setCurrentOrder(null);
        setMobileCartOpen(false);
        await refreshFloorState();
      } else {
        emitToast({ title: res.error ?? "Gagal membatalkan pesanan", tone: "error" });
      }
    });
  }, [currentOrderId, refreshFloorState]);

  // ─── Back to Table Selection (pos-kasir-f&b pattern) ───
  const cleanupEmptyDraft = useCallback((order: OrderWithItems | null) => {
    if (order && order.items.length === 0) {
      void cancelDraftOrder(order.id);
    }
  }, []);

  const handleBackToTables = () => {
    const hasItemsInOrder = Boolean(currentOrder && currentOrder.items.length > 0);
    cleanupEmptyDraft(currentOrder);
    setSelectedTableId(null);
    setCurrentOrderId(null);
    setCurrentOrder(null);
    setMobileCartOpen(false);
    void (async () => {
      if (hasItemsInOrder) {
        await flushPendingQtyUpdates();
      }
      await refreshFloorState();
    })();
  };

  // ─── Add Product ───
  const handleAddProduct = useCallback(
    (
      product: PosProduct,
      variantId?: string,
      toppingIds?: string[],
      variantSelections?: Array<{ groupId: string; optionId: string }>
    ) => {
      if (!currentOrderId) {
        emitToast({ title: "Pilih meja terlebih dahulu", tone: "info" });
        return;
      }
      void (async () => {
        await flushPendingQtyUpdates();
        const result = await addOrderItem(currentOrderId, {
          productId: product.id,
          variantId,
          variantSelections,
          toppingIds,
          quantity: 1,
        });
        if (result.ok) {
          await refreshOrder(currentOrderId);
        } else {
          emitToast({ title: result.error || "Gagal menambahkan produk", tone: "error" });
        }
      })();
    },
    [currentOrderId, flushPendingQtyUpdates, refreshOrder]
  );

  // ─── Update Qty (Instant 0ms Optimistic UI + Coalesced Server Sync) ───
  const handleUpdateQty = useCallback(
    (orderItemId: string, qty: number) => {
      if (!currentOrderId) return;

      // Apply immediate optimistic state update
      setCurrentOrder((prev) => {
        if (!prev) return prev;
        const nextItems =
          qty <= 0
            ? prev.items.filter((it) => it.id !== orderItemId)
            : prev.items.map((it) =>
                it.id === orderItemId
                  ? { ...it, quantity: qty, subtotal: it.price * qty }
                  : it
              );
        return applyClientTotals(prev, nextItems);
      });

      // Coalesce rapid +/- taps per item into a single server mutation
      const existingTimer = qtyTimersRef.current.get(orderItemId);
      if (existingTimer) clearTimeout(existingTimer);

      pendingQtyRef.current.set(orderItemId, qty);
      const timer = setTimeout(() => {
        qtyTimersRef.current.delete(orderItemId);
        const latestQty = pendingQtyRef.current.get(orderItemId);
        pendingQtyRef.current.delete(orderItemId);
        if (latestQty === undefined) return;

        void (async () => {
          const result = await updateOrderItemQty(orderItemId, latestQty);
          if (!result.ok) {
            emitToast({ title: result.error || "Gagal mengubah jumlah", tone: "error" });
            await refreshOrder(currentOrderId);
          } else if (pendingQtyRef.current.size === 0 && qtyTimersRef.current.size === 0) {
            await refreshOrder(currentOrderId);
          }
        })();
      }, 180);
      qtyTimersRef.current.set(orderItemId, timer);
    },
    [currentOrderId, applyClientTotals, refreshOrder]
  );

  // ─── Remove Item (Instant 0ms Optimistic UI) ───
  const handleRemoveItem = useCallback(
    (orderItemId: string) => {
      if (!currentOrderId) return;

      const existingTimer = qtyTimersRef.current.get(orderItemId);
      if (existingTimer) {
        clearTimeout(existingTimer);
        qtyTimersRef.current.delete(orderItemId);
      }
      pendingQtyRef.current.delete(orderItemId);

      setCurrentOrder((prev) => {
        if (!prev) return prev;
        const nextItems = prev.items.filter((it) => it.id !== orderItemId);
        return applyClientTotals(prev, nextItems);
      });

      void (async () => {
        const result = await removeOrderItem(orderItemId);
        if (!result.ok) {
          emitToast({ title: "Gagal menghapus item", tone: "error" });
          await refreshOrder(currentOrderId);
        } else if (pendingQtyRef.current.size === 0 && qtyTimersRef.current.size === 0) {
          await refreshOrder(currentOrderId);
        }
      })();
    },
    [currentOrderId, applyClientTotals, refreshOrder]
  );

  const handleEditItem = useCallback(
    async (
      orderItemId: string,
      updates: {
        variantId?: string;
        variantSelections?: Array<{ groupId: string; optionId: string }>;
        toppingIds?: string[];
        quantity: number;
        notes?: string;
      }
    ) => {
      if (!currentOrderId) return { ok: false, error: "Pesanan tidak ditemukan" };
      const existingTimer = qtyTimersRef.current.get(orderItemId);
      if (existingTimer) {
        clearTimeout(existingTimer);
        qtyTimersRef.current.delete(orderItemId);
      }
      pendingQtyRef.current.delete(orderItemId);

      const res = await updateOrderItem(orderItemId, updates);
      if (res.ok) {
        await refreshOrder(currentOrderId);
      }
      return res;
    },
    [currentOrderId, refreshOrder]
  );

  // ─── Pay ───
  const handlePay = () => {
    void (async () => {
      await flushPendingQtyUpdates();
      if (currentOrderId) await refreshOrder(currentOrderId);
      setShowPayModal(true);
    })();
  };

  // ─── Save Bill (Kirim Dapur / Simpan) ───
  const handleSaveBill = () => {
    void (async () => {
      await flushPendingQtyUpdates();
      // Return to table selection, order stays as draft
      setSelectedTableId(null);
      setCurrentOrderId(null);
      setCurrentOrder(null);
      setMobileCartOpen(false);
      emitToast({ title: "Pesanan disimpan ke daftar meja / tertahan", tone: "success" });
      await refreshFloorState();
    })();
  };

  // ─── Shift Management ───
  const handleCloseShift = async () => {
    if (!sessionId) return;
    startTransition(async () => {
      const summary = await getShiftSummary(sessionId);
      setShiftSummary(summary);
      setShiftModalMode("close");
      setShowShiftModal(true);
    });
  };

  const handleShiftSuccess = async (newSessionId?: string) => {
    if (shiftModalMode === "open" && newSessionId) {
      setSessionId(newSessionId);
      setSessionOpenedAt(new Date());
      setShowShiftModal(false);
      router.refresh();
    } else if (shiftModalMode === "close") {
      setShowShiftModal(false);
      if (isSessionMode) {
        try {
          await clearKasirSessionCookies();
        } catch {
          // ignore cleanup error
        }
        router.push("/dashboard");
      } else {
        await signOutKasirPublic();
      }
    }
  };

  // ─── Payment Success → Show Receipt ───
  const handlePaymentSuccess = async (paymentId: string) => {
    setShowPayModal(false);
    if (currentOrderId) {
      const order = await getOrderWithItems(currentOrderId);
      if (order?.payment && (order.status === "PAID" || order.payment.status === "PAID")) {
        setLastPayment({
          id: order.payment.id || paymentId,
          method: order.payment.method,
          totalAmount: order.payment.totalAmount,
          cashEntered: order.payment.cashEntered,
          changeAmount: order.payment.changeAmount,
          paidAt: order.payment.paidAt,
        });
        setShowReceiptModal(true);
      }
    }
  };

  // ─── After Receipt → New Order (pos-kasir-f&b handleNewOrderReset) ───
  const handleReceiptClose = () => {
    setShowReceiptModal(false);
    setLastPayment(null);
    setCurrentOrder(null);
    setCurrentOrderId(null);
    setSelectedTableId(null);
    setMobileCartOpen(false);
    void refreshFloorState(true);
    router.refresh();
  };

  // ─── Reprint Receipt from History ───
  const handleReprintOrder = useCallback((orderId: string) => {
    startTransition(async () => {
      const bundle = await getOrderForReceipt(orderId);
      if (bundle) {
        setReprintBundle(bundle);
      } else {
        emitToast({ title: "Data struk tidak ditemukan", tone: "error" });
      }
    });
  }, []);

  // ─── Tab Switch ───
  const handleTabChange = (tab: "pos" | "history" | "expenses") => {
    setActiveTab(tab);
    if (tab !== "pos") {
      cleanupEmptyDraft(currentOrder);
      setSelectedTableId(null);
      setCurrentOrderId(null);
      setCurrentOrder(null);
      setMobileCartOpen(false);
    } else {
      void refreshFloorState();
    }
  };

  // ═══════════════════════════════════════════
  // RENDER
  // ═══════════════════════════════════════════

  return (
    <div className="h-screen flex flex-col bg-slate-50 overflow-hidden">
      {/* ─── Navbar ─── */}
      {sessionId && sessionOpenedAt && (
        <KasirNavbar
          kasirName={kasirName}
          outletName={outletName}
          sessionOpenedAt={sessionOpenedAt}
          activeTab={activeTab}
          isSessionMode={isSessionMode}
          onTabChange={handleTabChange}
          onCloseShift={handleCloseShift}
        />
      )}

      {/* ─── Overdue Shift Warning Banner ─── */}
      {isOverdueShift && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 flex-shrink-0">
          <div className="flex items-center gap-2.5 text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <p className="text-xs font-semibold">
              Shift aktif dibuka pada <span className="font-mono font-bold">{shiftDateKey}</span> (hari sebelumnya). Tutup shift lama untuk memulai rekap shift hari ini.
            </p>
          </div>
          <button
            type="button"
            onClick={handleCloseShift}
            className="px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition-colors cursor-pointer shrink-0"
          >
            Tutup Shift Kemarin
          </button>
        </div>
      )}

      {/* ─── Main Container ─── */}
      <main className="flex-1 overflow-hidden flex flex-col">
        {!sessionId ? (
          /* ═══ Lock Screen: Shift belum dibuka ═══ */
          <div className="h-full flex items-center justify-center p-6 bg-slate-50">
            <div className="bg-white rounded-2xl shadow-xl border border-slate-200 p-8 text-center max-w-md w-full space-y-5">
              <div className="w-16 h-16 bg-rose-50 border border-rose-100 rounded-2xl flex items-center justify-center mx-auto text-rose-500">
                <ShieldCheck className="w-8 h-8" />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-lg font-bold text-slate-800">Sesi Kasir Terkunci</h2>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Silakan buka sesi kasir shift baru terlebih dahulu untuk memasukkan modal saldo awal kasir dan mulai melayani pesanan meja pelanggan.
                </p>
              </div>
              <button
                onClick={() => {
                  setShiftModalMode("open");
                  setShowShiftModal(true);
                }}
                className="w-full py-3 bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-xs rounded-xl transition-all shadow-md flex items-center justify-center gap-1.5 cursor-pointer"
                type="button"
              >
                Buka Shift Sekarang <ArrowRight className="w-4 h-4" />
              </button>

              {isSessionMode ? (
                <Link
                  href="/dashboard"
                  className="w-full py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs rounded-xl transition-all flex items-center justify-center gap-1.5"
                >
                  <ArrowLeft className="w-4 h-4" /> Kembali ke Dashboard
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => void signOutKasirPublic()}
                  className="w-full py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" /> Keluar Kasir
                </button>
              )}
            </div>
          </div>
        ) : activeTab === "pos" && isOverdueShift ? (
          /* ═══ Overdue Shift Gate (Android parity) ═══ */
          <div className="h-full flex items-center justify-center p-6 bg-slate-50">
            <div className="bg-white rounded-2xl shadow-xl border border-amber-200 max-w-2xl w-full overflow-hidden grid grid-cols-1 md:grid-cols-12">
              <div className="md:col-span-5 bg-slate-900 p-7 text-white flex flex-col justify-center space-y-3">
                <span className="inline-flex w-fit px-2.5 py-1 rounded-md bg-rose-500/20 text-rose-300 text-[10px] font-bold uppercase tracking-wider">
                  Shift Belum Ditutup
                </span>
                <h2 className="text-lg font-extrabold leading-snug">
                  Tutup Shift Sebelumnya Terlebih Dahulu
                </h2>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Outlet <strong className="text-white">{outletName}</strong> masih memiliki shift aktif dari tanggal{" "}
                  <span className="font-mono font-bold text-amber-300">{shiftDateKey}</span>.
                </p>
              </div>
              <div className="md:col-span-7 p-7 flex flex-col justify-center space-y-4">
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-1">
                  <p className="text-xs font-bold text-amber-900">Kasir: {kasirName}</p>
                  <p className="text-xs text-amber-800">
                    Untuk mencegah transaksi hari ini masuk ke laporan kemarin, selesaikan rekonsiliasi shift kemarin terlebih dahulu.
                  </p>
                </div>
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <button
                    type="button"
                    onClick={handleCloseShift}
                    className="flex-1 py-3 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-lg shadow-rose-100 cursor-pointer transition-all"
                  >
                    Tutup Shift Kemarin <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTabChange("history")}
                    className="py-3 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer transition-all"
                  >
                    Cek Riwayat
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : activeTab === "pos" ? (
          /* ═══ VIEW 1: Core POS — Responsive Grid 12 / 8:4 ═══ */
          <div className="relative flex-1 grid grid-cols-12 overflow-hidden">
            {/* Left col-span-12 lg:col-span-8: TableSelection OR ProductCatalog */}
            <div className="col-span-12 lg:col-span-8 p-4 sm:p-5 overflow-hidden flex flex-col h-full lg:border-r border-slate-200">
              {selectedTableId ? (
                <ProductCatalog
                  products={productsState}
                  categories={categories}
                  onAddProduct={handleAddProduct}
                  activeTableName={
                    selectedTableId === "takeaway"
                      ? "Takeaway"
                      : tables.find((t) => t.id === selectedTableId)?.name || selectedTableId
                  }
                  onBackToTables={handleBackToTables}
                />
              ) : (
                <TableSelection
                  tables={tables}
                  tableStatuses={tableStatusesState}
                  heldOrders={heldOrdersState}
                  selectedTableId={selectedTableId}
                  onSelectTable={handleSelectTable}
                  onResumeHeldOrder={handleResumeHeldOrder}
                  onCancelHeldOrder={handleCancelHeldOrder}
                />
              )}
            </div>

            {/* Desktop Right col-span-4: CartPanel (ALWAYS visible on >= lg) */}
            <div className="hidden lg:block lg:col-span-4 h-full overflow-hidden">
              <CartPanel
                order={currentOrder}
                products={productsState}
                businessId={businessId}
                businessTaxRate={businessTaxRate}
                businessServiceRate={businessServiceRate}
                onUpdateQty={handleUpdateQty}
                onRemoveItem={handleRemoveItem}
                onEditItem={handleEditItem}
                onPay={handlePay}
                onSaveBill={handleSaveBill}
                onRefreshOrder={refreshOrder}
                onCancelOrder={handleCancelActiveOrder}
                loading={isPending}
              />
            </div>

            {/* Mobile/Tablet Floating Cart Bar (< lg) */}
            {currentOrder && (
              <div className="lg:hidden fixed bottom-4 left-4 right-4 z-30">
                <button
                  type="button"
                  onClick={() => setMobileCartOpen(true)}
                  className="w-full py-3.5 px-5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white shadow-xl shadow-blue-900/25 flex items-center justify-between cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <ShoppingCart className="w-4 h-4" />
                    <span className="text-xs font-bold">
                      Keranjang ({currentOrder.items.reduce((sum, i) => sum + i.quantity, 0)} item)
                    </span>
                  </div>
                  <span className="text-sm font-black font-mono">
                    {formatCompactRp(currentOrder.totalAmount)}
                  </span>
                </button>
              </div>
            )}

            {/* Mobile/Tablet Slide-Over Cart Drawer */}
            {mobileCartOpen && (
              <div className="lg:hidden fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex justify-end">
                <div className="w-full max-w-md h-full bg-white shadow-2xl">
                  <CartPanel
                    order={currentOrder}
                    products={productsState}
                    businessId={businessId}
                    businessTaxRate={businessTaxRate}
                    businessServiceRate={businessServiceRate}
                    onUpdateQty={handleUpdateQty}
                    onRemoveItem={handleRemoveItem}
                    onEditItem={handleEditItem}
                    onPay={() => {
                      setMobileCartOpen(false);
                      handlePay();
                    }}
                    onSaveBill={handleSaveBill}
                    onRefreshOrder={refreshOrder}
                    onCancelOrder={handleCancelActiveOrder}
                    onCloseDrawer={() => setMobileCartOpen(false)}
                    loading={isPending}
                  />
                </div>
              </div>
            )}
          </div>
        ) : activeTab === "history" ? (
          /* ═══ VIEW 2: History / Laporan ═══ */
          <div className="flex-1 p-4 sm:p-5 overflow-y-auto">
            <LaporanPanel
              sessionId={sessionId ?? ""}
              outletId={outletId}
              kasirName={kasirName}
              outletName={outletName}
              onReprintOrder={handleReprintOrder}
            />
          </div>
        ) : (
          /* ═══ VIEW 3: Pengeluaran Harian Outlet ═══ */
          <div className="flex-1 p-4 sm:p-5 overflow-y-auto">
            <PosExpensesPanel
              outletName={outletName}
              initialExpenses={initialExpenses}
              initialTotalAmount={initialExpenseTotal}
              todayKey={todayKey}
              onTotalChange={setTodayExpenseTotal}
            />
          </div>
        )}
      </main>

      {/* ─── MODALS ─── */}
      {showShiftModal && (
        <ShiftModal
          mode={shiftModalMode}
          employeeId={employeeId}
          outletId={outletId}
          businessId={businessId}
          sessionId={shiftModalMode === "close" ? sessionId || undefined : undefined}
          summary={shiftModalMode === "close" ? shiftSummary || undefined : undefined}
          todayExpenseTotal={todayExpenseTotal}
          onSuccess={handleShiftSuccess}
          onCancel={() => setShowShiftModal(false)}
        />
      )}

      {showPayModal && currentOrder && (
        <PaymentModal
          order={currentOrder}
          paymentMethods={paymentMethods}
          employeeId={employeeId}
          onSuccess={handlePaymentSuccess}
          onClose={() => setShowPayModal(false)}
        />
      )}

      {showReceiptModal && currentOrder && lastPayment && (
        <ReceiptModal
          order={{
            ...currentOrder,
            taxRate: businessTaxRate,
            serviceRate: businessServiceRate,
          }}
          payment={lastPayment}
          businessName={businessName}
          businessAddress={businessAddress}
          businessPhone={businessPhone}
          businessLogo={businessLogo}
          kasirName={kasirName}
          receiptSettings={receiptSettings ?? undefined}
          autoPrint={autoPrintReceipt}
          onClose={handleReceiptClose}
        />
      )}

      {reprintBundle && (
        <ReceiptModal
          order={reprintBundle.order}
          payment={reprintBundle.payment}
          businessName={reprintBundle.businessName}
          businessAddress={reprintBundle.businessAddress}
          businessPhone={reprintBundle.businessPhone}
          businessLogo={reprintBundle.businessLogo}
          kasirName={reprintBundle.kasirName}
          receiptSettings={reprintBundle.receiptSettings}
          isReprint
          onClose={() => setReprintBundle(null)}
        />
      )}
    </div>
  );
}
