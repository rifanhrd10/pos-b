import type { Prisma } from "@prisma/client";
import { MobileApiError } from "@/lib/mobile-api";
import type { MobileAuthContext } from "@/lib/mobile-auth";
import { prisma } from "@/lib/prisma";

const promoInclude = {
  bundleItems: {
    include: {
      product: { select: { id: true, name: true, basePrice: true } },
    },
  },
} satisfies Prisma.PromoInclude;

type PromoWithBundle = Prisma.PromoGetPayload<{
  include: typeof promoInclude;
}>;

export type ValidationCartItem = {
  productId: string;
  quantity: number;
};

function currentJakartaHour(now = new Date()): number {
  const hourStr = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    hour12: false,
  }).format(now);
  return Number.parseInt(hourStr, 10) % 24;
}

export function checkPromoEligibility(
  promo: PromoWithBundle,
  subtotal?: number,
  now = new Date()
): { eligible: boolean; reason: string | null } {
  if (!promo.isActive) {
    return { eligible: false, reason: "Promo tidak aktif" };
  }
  if (promo.startDate && promo.startDate > now) {
    return { eligible: false, reason: "Promo belum dimulai" };
  }
  if (promo.endDate && promo.endDate < now) {
    return { eligible: false, reason: "Promo sudah berakhir" };
  }
  if (promo.startHour !== null && promo.endHour !== null) {
    const hour = currentJakartaHour(now);
    if (hour < promo.startHour || hour >= promo.endHour) {
      return {
        eligible: false,
        reason: `Promo hanya berlaku jam ${promo.startHour}:00 - ${promo.endHour}:00 WIB`,
      };
    }
  }
  if (promo.usageLimit !== null && promo.usageCount >= promo.usageLimit) {
    return { eligible: false, reason: "Kuota promo sudah habis" };
  }
  if (subtotal !== undefined && promo.minOrderAmount !== null && subtotal < promo.minOrderAmount) {
    return {
      eligible: false,
      reason: `Minimal pembelian Rp ${Math.round(promo.minOrderAmount).toLocaleString("id-ID")}`,
    };
  }
  return { eligible: true, reason: null };
}

export function calculatePromoDiscount(
  promo: PromoWithBundle,
  subtotal: number,
  items: ValidationCartItem[] = []
): number {
  if (subtotal <= 0) return 0;

  if (promo.type === "BUNDLE") {
    let totalBundleDiscount = 0;
    for (const bundleItem of promo.bundleItems) {
      const totalQty = items
        .filter((item) => item.productId === bundleItem.productId)
        .reduce((sum, item) => sum + item.quantity, 0);
      if (totalQty >= bundleItem.requiredQty) {
        totalBundleDiscount += bundleItem.freeQty * bundleItem.product.basePrice;
      }
    }
    return Math.min(Math.round(totalBundleDiscount), Math.round(subtotal));
  }

  if (promo.discountType === "PERCENTAGE") {
    const raw = subtotal * (promo.discountValue / 100);
    const capped = promo.maxDiscount != null ? Math.min(raw, promo.maxDiscount) : raw;
    return Math.min(Math.round(capped), Math.round(subtotal));
  }

  return Math.min(Math.round(promo.discountValue), Math.round(subtotal));
}

export function serializeMobilePromo(
  promo: PromoWithBundle,
  subtotal?: number,
  items: ValidationCartItem[] = []
) {
  const eligibility = checkPromoEligibility(promo, subtotal);
  const estimatedDiscount =
    subtotal !== undefined && eligibility.eligible
      ? calculatePromoDiscount(promo, subtotal, items)
      : null;

  return {
    id: promo.id,
    name: promo.name,
    description: promo.description ?? null,
    type: promo.type,
    discountType: promo.discountType,
    discountValue: promo.discountValue,
    code: promo.code ?? null,
    minOrderAmount: promo.minOrderAmount != null ? Math.round(promo.minOrderAmount) : null,
    maxDiscount: promo.maxDiscount != null ? Math.round(promo.maxDiscount) : null,
    usageLimit: promo.usageLimit,
    usageCount: promo.usageCount,
    startDate: promo.startDate ? promo.startDate.getTime() : null,
    endDate: promo.endDate ? promo.endDate.getTime() : null,
    startHour: promo.startHour,
    endHour: promo.endHour,
    isActive: promo.isActive,
    eligible: eligibility.eligible,
    ineligibleReason: eligibility.reason,
    estimatedDiscount,
    bundleItems: promo.bundleItems.map((b) => ({
      id: b.id,
      productId: b.productId,
      productName: b.product.name,
      requiredQty: b.requiredQty,
      freeQty: b.freeQty,
    })),
    updatedAt: promo.updatedAt.getTime(),
  };
}

export async function queryMobilePromos(
  context: MobileAuthContext,
  options: { subtotal?: number; includeIneligible?: boolean }
) {
  const now = new Date();
  const promos = await prisma.promo.findMany({
    where: {
      businessId: context.businessId,
      isActive: true,
      AND: [
        { OR: [{ startDate: null }, { startDate: { lte: now } }] },
        { OR: [{ endDate: null }, { endDate: { gte: now } }] },
      ],
    },
    include: promoInclude,
    orderBy: [{ type: "asc" }, { name: "asc" }],
  });

  const activeQuotaPromos = promos.filter(
    (p) => p.usageLimit === null || p.usageCount < p.usageLimit
  );

  const serialized = activeQuotaPromos
    .map((p) => serializeMobilePromo(p, options.subtotal))
    .filter((p) => (options.includeIneligible === false ? p.eligible : true))
    .sort((a, b) => Number(b.eligible) - Number(a.eligible));

  return serialized;
}

export async function validateMobilePromo(
  context: MobileAuthContext,
  input: {
    promoId?: string;
    code?: string;
    subtotal: number;
    items?: ValidationCartItem[];
  }
) {
  const promoId = input.promoId?.trim();
  const code = input.code?.trim().toUpperCase();

  if (!promoId && !code) {
    throw new MobileApiError(
      422,
      "PROMO_SELECTOR_REQUIRED",
      "Isi promoId atau code voucher untuk memvalidasi promo"
    );
  }

  const promo = await prisma.promo.findFirst({
    where: {
      businessId: context.businessId,
      ...(promoId ? { id: promoId } : { code }),
    },
    include: promoInclude,
  });

  if (!promo) {
    throw new MobileApiError(
      404,
      "PROMO_NOT_FOUND",
      code ? "Kode promo tidak ditemukan" : "Promo tidak ditemukan"
    );
  }

  const eligibility = checkPromoEligibility(promo, input.subtotal);
  if (!eligibility.eligible) {
    throw new MobileApiError(
      422,
      "PROMO_NOT_ELIGIBLE",
      eligibility.reason ?? "Promo tidak dapat diterapkan"
    );
  }

  const items = input.items ?? [];
  if (promo.type === "BUNDLE" && items.length === 0) {
    throw new MobileApiError(
      422,
      "BUNDLE_ITEMS_REQUIRED",
      "Promo bundle membutuhkan daftar items untuk menghitung potongan"
    );
  }

  const discountAmount = calculatePromoDiscount(promo, input.subtotal, items);
  if (discountAmount <= 0) {
    throw new MobileApiError(
      422,
      "PROMO_NOT_APPLICABLE",
      "Promo tidak memenuhi syarat pada item keranjang saat ini"
    );
  }

  return {
    valid: true,
    promo: serializeMobilePromo(promo, input.subtotal, items),
    subtotal: Math.round(input.subtotal),
    discountAmount,
    netSubtotal: Math.max(0, Math.round(input.subtotal) - discountAmount),
  };
}
