import type { NextRequest } from "next/server";
import { z } from "zod";
import { MobileApiError } from "@/lib/mobile-api";
import { type MobileAuthContext, requireOutlet } from "@/lib/mobile-auth";
import { selectedOutletId } from "@/lib/mobile-shift";
import {
  ExpenseUploadError,
  parseExpenseDateInput,
  saveUploadedReceiptFile,
} from "@/lib/expenses";

const createPayloadSchema = z.object({
  description: z.string().trim().min(2, "Keterangan minimal 2 karakter").max(255),
  amount: z.coerce.number().int("Nominal harus bilangan bulat").positive("Nominal harus lebih dari 0").max(1_000_000_000),
  outletId: z.string().trim().optional().nullable(),
  receiptUrl: z.string().trim().optional().nullable(),
  expenseDate: z.union([z.string(), z.number()]).optional(),
});

const updatePayloadSchema = z.object({
  description: z.string().trim().min(2, "Keterangan minimal 2 karakter").max(255).optional(),
  amount: z.coerce.number().int("Nominal harus bilangan bulat").positive("Nominal harus lebih dari 0").max(1_000_000_000).optional(),
  outletId: z.string().trim().optional().nullable(),
  receiptUrl: z.string().trim().optional().nullable(),
  expenseDate: z.union([z.string(), z.number()]).optional(),
});

function parseClientExpenseDate(value?: string | number): Date | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value === "number") {
    const dt = new Date(value);
    return Number.isNaN(dt.getTime()) ? new Date() : dt;
  }
  const numeric = Number(value);
  if (/^\d{10,13}$/.test(value.trim()) && Number.isFinite(numeric)) {
    const dt = new Date(value.trim().length === 10 ? numeric * 1000 : numeric);
    return Number.isNaN(dt.getTime()) ? new Date() : dt;
  }
  return parseExpenseDateInput(value);
}

export async function handleReceiptFileUpload(file: File) {
  try {
    return await saveUploadedReceiptFile(file);
  } catch (err) {
    if (err instanceof ExpenseUploadError) {
      throw new MobileApiError(err.status, err.code, err.message);
    }
    throw err;
  }
}

export function resolveMobileOutletId(context: MobileAuthContext, requestedOutletId?: string | null) {
  if (requestedOutletId) {
    requireOutlet(context, requestedOutletId);
    return requestedOutletId;
  }
  return selectedOutletId(context);
}

async function readRawExpenseBody(request: NextRequest) {
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("multipart/form-data")) {
    const formData = await request.formData();
    const maybeFile = (formData.get("file") ?? formData.get("receipt")) as File | null;
    let uploadedReceiptUrl: string | undefined;

    if (maybeFile && typeof maybeFile !== "string" && maybeFile.size > 0) {
      const saved = await handleReceiptFileUpload(maybeFile);
      uploadedReceiptUrl = saved.url;
    }

    const rawReceiptUrl = formData.get("receiptUrl");
    const hasReceiptUrlField = formData.has("receiptUrl");

    return {
      description: formData.has("description") ? String(formData.get("description") ?? "") : undefined,
      amount: formData.has("amount") ? formData.get("amount") : undefined,
      outletId: formData.has("outletId") ? (String(formData.get("outletId") ?? "").trim() || null) : undefined,
      expenseDate: formData.has("expenseDate") ? String(formData.get("expenseDate") ?? "") : undefined,
      receiptUrl:
        uploadedReceiptUrl !== undefined
          ? uploadedReceiptUrl
          : hasReceiptUrlField
            ? String(rawReceiptUrl ?? "").trim() || null
            : undefined,
    };
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    throw new MobileApiError(400, "INVALID_JSON", "Body request harus berupa JSON atau multipart/form-data");
  }
  return body;
}

export async function parseCreateExpenseRequest(request: NextRequest, context: MobileAuthContext) {
  const raw = await readRawExpenseBody(request);
  const parsed = createPayloadSchema.safeParse(raw);
  if (!parsed.success) {
    throw new MobileApiError(422, "VALIDATION_ERROR", parsed.error.issues[0].message, parsed.error.flatten());
  }

  const outletId = resolveMobileOutletId(context, parsed.data.outletId);

  return {
    description: parsed.data.description,
    amount: parsed.data.amount,
    outletId,
    receiptUrl: parsed.data.receiptUrl || null,
    expenseDate: parseClientExpenseDate(parsed.data.expenseDate) ?? new Date(),
  };
}

export async function parseUpdateExpenseRequest(request: NextRequest, context: MobileAuthContext) {
  const raw = await readRawExpenseBody(request);
  const parsed = updatePayloadSchema.safeParse(raw);
  if (!parsed.success) {
    throw new MobileApiError(422, "VALIDATION_ERROR", parsed.error.issues[0].message, parsed.error.flatten());
  }

  if (parsed.data.outletId) {
    requireOutlet(context, parsed.data.outletId);
  }

  const updateData: {
    description?: string;
    amount?: number;
    outletId?: string | null;
    receiptUrl?: string | null;
    expenseDate?: Date;
  } = {};

  if (parsed.data.description !== undefined) updateData.description = parsed.data.description;
  if (parsed.data.amount !== undefined) updateData.amount = parsed.data.amount;
  if (parsed.data.outletId !== undefined) updateData.outletId = parsed.data.outletId || null;
  if (parsed.data.receiptUrl !== undefined) updateData.receiptUrl = parsed.data.receiptUrl || null;
  if (parsed.data.expenseDate !== undefined) {
    const parsedDate = parseClientExpenseDate(parsed.data.expenseDate);
    if (parsedDate) updateData.expenseDate = parsedDate;
  }

  return updateData;
}
