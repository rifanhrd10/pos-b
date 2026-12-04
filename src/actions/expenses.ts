"use server";

import { revalidatePath } from "next/cache";
import { auth, getBusinessContext } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { parseCurrencyValue } from "@/lib/currency";
import { dailyExpenseSchema } from "@/lib/validations";
import {
  getExpenseReportData,
  parseExpenseDateInput,
  queryDailyExpenses,
} from "@/lib/expenses";
import { jakartaDateKey } from "@/lib/mobile-shift";

async function getAuthorizedExpenseContext() {
  const session = await auth();
  if (!session?.user?.id) return null;

  const ctx = await getBusinessContext(session.user.id);
  if (!ctx?.businessId) return null;

  const employee = await prisma.employee.findFirst({
    where: { userId: session.user.id, businessId: ctx.businessId, isActive: true },
    select: { id: true },
  });

  return {
    userId: session.user.id,
    businessId: ctx.businessId,
    employeeId: employee?.id ?? null,
  };
}

async function resolveValidOutletId(businessId: string, outletId?: string | null) {
  if (!outletId || outletId === "all") return null;
  const outlet = await prisma.outlet.findFirst({
    where: { id: outletId, businessId },
    select: { id: true },
  });
  return outlet?.id ?? null;
}

export async function getDailyExpensesAction(params: {
  businessId: string;
  outletId?: string | null;
  startDate?: Date;
  endDate?: Date;
  search?: string | null;
}) {
  return queryDailyExpenses(params);
}

export async function getDailyExpenseReportAction(params: {
  businessId: string;
  outletId?: string | null;
  startDate: Date;
  endDate: Date;
  search?: string | null;
}) {
  return getExpenseReportData(params);
}

export async function createDailyExpense(formData: FormData) {
  const authCtx = await getAuthorizedExpenseContext();
  if (!authCtx) return { error: "Unauthorized" };

  const parsedAmount = parseCurrencyValue(formData.get("amount"));
  const raw = {
    description: (formData.get("description") as string) ?? "",
    amount: parsedAmount ?? 0,
    outletId: ((formData.get("outletId") as string) || "").trim() || null,
    receiptUrl: ((formData.get("receiptUrl") as string) || "").trim() || null,
    expenseDate: ((formData.get("expenseDate") as string) || "").trim() || undefined,
  };

  const parsed = dailyExpenseSchema.safeParse(raw);
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const validOutletId = await resolveValidOutletId(authCtx.businessId, parsed.data.outletId);

  await prisma.dailyExpense.create({
    data: {
      businessId: authCtx.businessId,
      outletId: validOutletId,
      employeeId: authCtx.employeeId,
      createdById: authCtx.userId,
      description: parsed.data.description,
      amount: parsed.data.amount,
      receiptUrl: parsed.data.receiptUrl || null,
      expenseDate: parseExpenseDateInput(parsed.data.expenseDate),
    },
  });

  revalidatePath("/expenses");
  revalidatePath("/reports/expenses");
  return { success: true };
}

export async function updateDailyExpense(id: string, formData: FormData) {
  const authCtx = await getAuthorizedExpenseContext();
  if (!authCtx) return { error: "Unauthorized" };

  const existing = await prisma.dailyExpense.findFirst({
    where: { id, businessId: authCtx.businessId },
    select: { id: true, expenseDate: true },
  });
  if (!existing) return { error: "Data pengeluaran tidak ditemukan" };

  const parsedAmount = parseCurrencyValue(formData.get("amount"));
  const raw = {
    description: (formData.get("description") as string) ?? "",
    amount: parsedAmount ?? 0,
    outletId: ((formData.get("outletId") as string) || "").trim() || null,
    receiptUrl: ((formData.get("receiptUrl") as string) || "").trim() || null,
    expenseDate: ((formData.get("expenseDate") as string) || "").trim() || undefined,
  };

  const parsed = dailyExpenseSchema.safeParse(raw);
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const validOutletId = await resolveValidOutletId(authCtx.businessId, parsed.data.outletId);
  const nextExpenseDate =
    parsed.data.expenseDate && parsed.data.expenseDate === jakartaDateKey(existing.expenseDate)
      ? existing.expenseDate
      : parseExpenseDateInput(parsed.data.expenseDate);

  await prisma.dailyExpense.update({
    where: { id },
    data: {
      outletId: validOutletId,
      description: parsed.data.description,
      amount: parsed.data.amount,
      receiptUrl: parsed.data.receiptUrl || null,
      expenseDate: nextExpenseDate,
    },
  });

  revalidatePath("/expenses");
  revalidatePath("/reports/expenses");
  return { success: true };
}

export async function deleteDailyExpense(id: string) {
  const authCtx = await getAuthorizedExpenseContext();
  if (!authCtx) return { error: "Unauthorized" };

  const existing = await prisma.dailyExpense.findFirst({
    where: { id, businessId: authCtx.businessId },
    select: { id: true },
  });
  if (!existing) return { error: "Data pengeluaran tidak ditemukan" };

  await prisma.dailyExpense.delete({ where: { id } });

  revalidatePath("/expenses");
  revalidatePath("/reports/expenses");
  return { success: true };
}
