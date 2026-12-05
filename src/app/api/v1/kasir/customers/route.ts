import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiError, MobileApiError, noStoreJson } from "@/lib/mobile-api";
import { authenticateMobile } from "@/lib/mobile-auth";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

const createCustomerSchema = z.object({
  name: z.string().trim().min(2, "Nama pelanggan minimal 2 karakter").max(200),
  phone: z.string().trim().max(50).nullable().optional(),
  email: z.string().trim().email("Format email tidak valid").max(200).nullable().optional().or(z.literal("")),
  notes: z.string().trim().max(500).nullable().optional(),
});

export async function GET(request: NextRequest) {
  try {
    const context = await authenticateMobile(request);
    const sp = request.nextUrl.searchParams;
    const search = sp.get("search")?.trim() ?? "";

    const limitRaw = Number(sp.get("limit") ?? 30);
    const offsetRaw = Number(sp.get("offset") ?? 0);
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.trunc(limitRaw), 1), 100) : 30;
    const offset = Number.isFinite(offsetRaw) ? Math.max(Math.trunc(offsetRaw), 0) : 0;

    const where = {
      businessId: context.businessId,
      isActive: true,
      deletedAt: null,
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" as const } },
              { phone: { contains: search, mode: "insensitive" as const } },
              { email: { contains: search, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };

    const [totalCount, customers] = await Promise.all([
      prisma.customer.count({ where }),
      prisma.customer.findMany({
        where,
        orderBy: [{ updatedAt: "desc" }, { createdAt: "desc" }],
        take: limit,
        skip: offset,
        select: {
          id: true,
          businessId: true,
          name: true,
          phone: true,
          email: true,
          notes: true,
          totalVisits: true,
          totalSpent: true,
          lastVisit: true,
          updatedAt: true,
        },
      }),
    ]);

    return noStoreJson({
      customers: customers.map((c) => ({
        id: c.id,
        businessId: c.businessId,
        name: c.name,
        phone: c.phone,
        email: c.email,
        notes: c.notes,
        totalVisits: c.totalVisits,
        totalSpent: Math.round(c.totalSpent),
        lastVisit: c.lastVisit ? c.lastVisit.getTime() : null,
        updatedAt: c.updatedAt.getTime(),
      })),
      pagination: {
        limit,
        offset,
        totalCount,
        hasMore: offset + customers.length < totalCount,
      },
      serverTime: Date.now(),
    });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const context = await authenticateMobile(request);
    const parsed = createCustomerSchema.safeParse(await request.json());
    if (!parsed.success) {
      throw new MobileApiError(
        422,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Data pelanggan tidak valid",
        parsed.error.flatten()
      );
    }

    const name = parsed.data.name;
    const phone = parsed.data.phone?.trim() || null;
    const email = parsed.data.email?.trim() || null;
    const notes = parsed.data.notes?.trim() || null;

    if (phone) {
      const duplicate = await prisma.customer.findFirst({
        where: { businessId: context.businessId, deletedAt: null, phone },
        select: { id: true },
      });
      if (duplicate) {
        throw new MobileApiError(409, "CUSTOMER_PHONE_EXISTS", "Nomor telepon pelanggan sudah terdaftar");
      }
    }

    const customer = await prisma.$transaction(async (tx) => {
      const created = await tx.customer.create({
        data: {
          businessId: context.businessId,
          name,
          phone,
          email,
          notes,
          isActive: true,
        },
        select: {
          id: true,
          businessId: true,
          name: true,
          phone: true,
          email: true,
          notes: true,
          totalVisits: true,
          totalSpent: true,
          lastVisit: true,
          updatedAt: true,
        },
      });
      await tx.syncChange.create({
        data: {
          businessId: context.businessId,
          entityType: "customer",
          entityId: created.id,
          operation: "insert",
        },
      });
      return created;
    });

    return noStoreJson(
      {
        customer: {
          id: customer.id,
          businessId: customer.businessId,
          name: customer.name,
          phone: customer.phone,
          email: customer.email,
          notes: customer.notes,
          totalVisits: customer.totalVisits,
          totalSpent: Math.round(customer.totalSpent),
          lastVisit: customer.lastVisit ? customer.lastVisit.getTime() : null,
          updatedAt: customer.updatedAt.getTime(),
        },
        serverTime: Date.now(),
      },
      201
    );
  } catch (error) {
    return apiError(error);
  }
}
