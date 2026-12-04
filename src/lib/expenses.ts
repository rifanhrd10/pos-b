import { randomUUID } from "crypto";
import fs from "fs/promises";
import path from "path";
import { prisma } from "@/lib/prisma";
import { resolveUploadDir } from "@/lib/uploads";
import { jakartaDateKey } from "@/lib/mobile-shift";

const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export class ExpenseUploadError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export function resolveMediaUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;
  const mediaBaseUrl = process.env.MOBILE_MEDIA_BASE_URL?.replace(/\/$/, "");
  return mediaBaseUrl ? `${mediaBaseUrl}/${value.replace(/^\//, "")}` : value;
}

export async function saveUploadedReceiptFile(file: File) {
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    throw new ExpenseUploadError(400, "UNSUPPORTED_FILE_TYPE", "Format nota harus JPG, PNG, atau WEBP");
  }
  if (file.size <= 0) {
    throw new ExpenseUploadError(400, "EMPTY_FILE", "File nota kosong");
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new ExpenseUploadError(400, "FILE_TOO_LARGE", "Ukuran file nota maksimal 5MB");
  }

  const bytes = await file.arrayBuffer();
  const buffer = Buffer.from(bytes);

  const ext = path.extname(file.name).toLowerCase() || (file.type === "image/webp" ? ".webp" : file.type === "image/png" ? ".png" : ".jpg");
  const baseName = path.basename(file.name, path.extname(file.name)).replace(/[^a-zA-Z0-9.\-_]/g, "_");
  const safeName = `${baseName || "nota"}${ext}`;
  const uniqueName = `${Date.now()}-${randomUUID()}-${safeName}`;
  const uploadDir = resolveUploadDir();

  await fs.mkdir(uploadDir, { recursive: true });
  await fs.writeFile(path.join(uploadDir, uniqueName), buffer);

  return {
    url: `/uploads/${uniqueName}`,
    filename: uniqueName,
    size: buffer.length,
  };
}

export function parseExpenseDateInput(value?: string | null): Date {
  if (!value || !value.trim()) {
    return new Date();
  }
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const todayKey = jakartaDateKey(new Date());
    // When user picks today's date in YYYY-MM-DD, preserve current time-of-day
    if (trimmed === todayKey) {
      return new Date();
    }
    const parsed = new Date(`${trimmed}T12:00:00+07:00`);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

export function jakartaDayRange(startStr: string, endStr?: string) {
  const start = new Date(`${startStr}T00:00:00+07:00`);
  const end = new Date(`${endStr || startStr}T23:59:59.999+07:00`);
  return { start, end };
}

export interface ExpenseQueryFilters {
  businessId: string;
  outletId?: string | null;
  startDate?: Date;
  endDate?: Date;
  search?: string | null;
  limit?: number;
  offset?: number;
}

export async function queryDailyExpenses(filters: ExpenseQueryFilters) {
  const where = {
    businessId: filters.businessId,
    ...(filters.outletId && filters.outletId !== "all" ? { outletId: filters.outletId } : {}),
    ...(filters.startDate || filters.endDate
      ? {
          expenseDate: {
            ...(filters.startDate ? { gte: filters.startDate } : {}),
            ...(filters.endDate ? { lte: filters.endDate } : {}),
          },
        }
      : {}),
    ...(filters.search?.trim()
      ? {
          description: {
            contains: filters.search.trim(),
            mode: "insensitive" as const,
          },
        }
      : {}),
  };

  const [items, totalCount] = await Promise.all([
    prisma.dailyExpense.findMany({
      where,
      include: {
        outlet: { select: { id: true, name: true } },
        employee: { select: { id: true, name: true } },
        createdBy: { select: { id: true, name: true } },
      },
      orderBy: [{ expenseDate: "desc" }, { createdAt: "desc" }],
      ...(typeof filters.limit === "number" ? { take: filters.limit } : {}),
      ...(typeof filters.offset === "number" ? { skip: filters.offset } : {}),
    }),
    prisma.dailyExpense.count({ where }),
  ]);

  return { items, totalCount };
}

export async function getExpenseReportData(filters: {
  businessId: string;
  outletId?: string | null;
  startDate: Date;
  endDate: Date;
  search?: string | null;
}) {
  const { items } = await queryDailyExpenses(filters);

  const totalAmount = items.reduce((sum, item) => sum + item.amount, 0);
  const totalCount = items.length;
  const withReceiptCount = items.filter((item) => Boolean(item.receiptUrl)).length;
  const withoutReceiptCount = totalCount - withReceiptCount;

  const dayMap = new Map<string, { date: string; totalAmount: number; count: number }>();
  const outletMap = new Map<string, { outletId: string; outletName: string; totalAmount: number; count: number }>();

  let highestExpense: (typeof items)[number] | null = null;

  for (const item of items) {
    if (!highestExpense || item.amount > highestExpense.amount) {
      highestExpense = item;
    }

    const dateKey = jakartaDateKey(item.expenseDate);
    const dayEntry = dayMap.get(dateKey) ?? { date: dateKey, totalAmount: 0, count: 0 };
    dayEntry.totalAmount += item.amount;
    dayEntry.count += 1;
    dayMap.set(dateKey, dayEntry);

    const oId = item.outlet?.id ?? "UNASSIGNED";
    const oName = item.outlet?.name ?? "Pusat / Umum";
    const outletEntry = outletMap.get(oId) ?? { outletId: oId, outletName: oName, totalAmount: 0, count: 0 };
    outletEntry.totalAmount += item.amount;
    outletEntry.count += 1;
    outletMap.set(oId, outletEntry);
  }

  const dailyBreakdown = Array.from(dayMap.values()).sort((a, b) => a.date.localeCompare(b.date));
  const byOutlet = Array.from(outletMap.values()).sort((a, b) => b.totalAmount - a.totalAmount);
  const activeDays = dailyBreakdown.length;

  return {
    items,
    dailyBreakdown,
    byOutlet,
    summary: {
      totalAmount,
      totalCount,
      withReceiptCount,
      withoutReceiptCount,
      activeDays,
      averagePerDay: activeDays > 0 ? Math.round(totalAmount / activeDays) : 0,
      averagePerItem: totalCount > 0 ? Math.round(totalAmount / totalCount) : 0,
      highestAmount: highestExpense?.amount ?? 0,
      highestDescription: highestExpense?.description ?? null,
    },
  };
}

export type ExpenseRecordWithRelations = Awaited<ReturnType<typeof queryDailyExpenses>>["items"][number];

export function serializeExpenseForMobile(item: ExpenseRecordWithRelations) {
  return {
    id: item.id,
    businessId: item.businessId,
    outletId: item.outletId,
    outletName: item.outlet?.name ?? null,
    employeeId: item.employeeId,
    employeeName: item.employee?.name ?? item.createdBy?.name ?? null,
    description: item.description,
    amount: Math.round(item.amount),
    receiptUrl: resolveMediaUrl(item.receiptUrl),
    receiptPath: item.receiptUrl,
    dateKey: jakartaDateKey(item.expenseDate),
    expenseDate: item.expenseDate.getTime(),
    expenseDateIso: item.expenseDate.toISOString(),
    createdAt: item.createdAt.getTime(),
    updatedAt: item.updatedAt.getTime(),
  };
}
