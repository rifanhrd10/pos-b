import { redirect } from "next/navigation";
import {
  getActiveSession,
  getTables,
  getTableStatuses,
  getHeldOrders,
  getPosProducts,
  getPosCategories,
  getPaymentMethods,
} from "@/actions/kasir";
import { jakartaDayRange, queryDailyExpenses } from "@/lib/expenses";
import { resolveKasirSessionContext } from "@/lib/kasir-context";
import { jakartaDateKey } from "@/lib/mobile-shift";
import { prisma } from "@/lib/prisma";
import { PosClient } from "./pos-client";

export const dynamic = "force-dynamic";

export default async function PosPage() {
  const ctx = await resolveKasirSessionContext();

  if (!ctx.isKasirCookieMode && !ctx.isSessionMode) {
    redirect("/kasir/enter");
  }

  if (!ctx.employee) {
    redirect(ctx.isSessionMode ? "/dashboard" : "/kasir/enter");
  }

  if (!ctx.resolvedOutletId) {
    if (ctx.outlets.length > 1) {
      redirect("/outlet");
    }
    redirect(ctx.isSessionMode ? "/outlets" : "/kasir/enter");
  }

  const employeeId = ctx.employee.id;
  const outletId = ctx.resolvedOutletId;

  const activeSession = await getActiveSession(employeeId, outletId);

  const outlet = await prisma.outlet.findUnique({
    where: { id: outletId },
    select: { name: true, address: true, phone: true, businessId: true },
  });

  if (!outlet) {
    redirect(ctx.isSessionMode ? "/outlet" : "/kasir/enter");
  }

  const business = await prisma.business.findUnique({
    where: { id: outlet.businessId },
    select: {
      name: true,
      address: true,
      phone: true,
      logo: true,
      taxRate: true,
      serviceRate: true,
    },
  });

  const businessTaxRate = business?.taxRate ?? 0;
  const businessServiceRate = business?.serviceRate ?? 0;

  const todayKey = jakartaDateKey(new Date());
  const { start: expenseStart, end: expenseEnd } = jakartaDayRange(todayKey);

  const [tables, tableStatuses, heldOrders, products, categories, rawPaymentMethods, businessSettings, expensesResult] =
    await Promise.all([
      getTables(outletId),
      getTableStatuses(outletId),
      getHeldOrders(outletId),
      getPosProducts(outlet.businessId, outletId),
      getPosCategories(outlet.businessId),
      getPaymentMethods(outlet.businessId),
      prisma.businessSettings.findUnique({
        where: { businessId: outlet.businessId },
        select: {
          receiptHeader1: true,
          receiptHeader2: true,
          receiptHeader3: true,
          receiptFooter: true,
          receiptShowLogo: true,
          receiptShowAddress: true,
          receiptShowPhone: true,
          receiptShowKasir: true,
          receiptThankYou: true,
          autoPrintReceipt: true,
        },
      }),
      queryDailyExpenses({
        businessId: outlet.businessId,
        outletId,
        startDate: expenseStart,
        endDate: expenseEnd,
        limit: 100,
      }),
    ]);

  const paymentMethods = rawPaymentMethods.map((m) => ({
    id: m.id,
    type: m.type,
    name: m.name,
    qrisImage: m.qrisImage,
    qrisNote: m.qrisNote,
    bankName: m.bankName,
    accountNumber: m.accountNumber,
    accountName: m.accountName,
    isDynamicGateway: Boolean(m.apiKey && m.provider && m.provider !== "CUSTOM"),
  }));

  const initialExpenses = expensesResult.items.map((item) => ({
    id: item.id,
    outletId: item.outletId,
    outletName: item.outlet?.name ?? null,
    employeeName: item.employee?.name ?? item.createdBy?.name ?? null,
    description: item.description,
    amount: item.amount,
    receiptUrl: item.receiptUrl,
    dateKey: jakartaDateKey(item.expenseDate),
    expenseDateIso: item.expenseDate.toISOString(),
  }));
  const initialExpenseTotal = expensesResult.items.reduce((sum, item) => sum + item.amount, 0);

  const receiptSettings = businessSettings ? {
    header1: businessSettings.receiptHeader1,
    header2: businessSettings.receiptHeader2,
    header3: businessSettings.receiptHeader3,
    footer: businessSettings.receiptFooter,
    showLogo: businessSettings.receiptShowLogo ?? undefined,
    showAddress: businessSettings.receiptShowAddress ?? undefined,
    showPhone: businessSettings.receiptShowPhone ?? undefined,
    showKasir: businessSettings.receiptShowKasir ?? undefined,
    thankYou: businessSettings.receiptThankYou,
  } : null;

  return (
    <PosClient
      kasirName={ctx.employee.name}
      outletName={outlet.name}
      businessName={business?.name ?? ""}
      businessAddress={outlet.address || business?.address}
      businessPhone={outlet.phone || business?.phone}
      businessLogo={business?.logo}
      autoPrintReceipt={businessSettings?.autoPrintReceipt ?? false}
      employeeId={employeeId}
      outletId={outletId}
      businessId={outlet.businessId}
      isSessionMode={ctx.isSessionMode}
      activeSession={activeSession}
      tables={tables}
      tableStatuses={tableStatuses}
      initialHeldOrders={heldOrders}
      products={products}
      categories={categories}
      businessTaxRate={businessTaxRate}
      businessServiceRate={businessServiceRate}
      paymentMethods={paymentMethods}
      receiptSettings={receiptSettings}
      initialExpenses={initialExpenses}
      initialExpenseTotal={initialExpenseTotal}
      todayKey={todayKey}
    />
  );
}
