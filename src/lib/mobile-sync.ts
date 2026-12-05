import type { MobileAuthContext } from "@/lib/mobile-auth";
import { prisma } from "@/lib/prisma";

const version = (date: Date) => date.getTime();

function mobileImageUrl(value: string | null) {
  if (!value || /^https?:\/\//i.test(value)) return value;
  const mediaBaseUrl = process.env.MOBILE_MEDIA_BASE_URL?.replace(/\/$/, "");
  return mediaBaseUrl ? `${mediaBaseUrl}/${value.replace(/^\//, "")}` : value;
}

export async function currentSyncCursor(businessId: string) {
  const latest = await prisma.syncChange.findFirst({
    where: { businessId },
    orderBy: { sequence: "desc" },
    select: { sequence: true },
  });
  return (latest?.sequence ?? BigInt(0)).toString();
}

export async function catalogSnapshot(
  context: MobileAuthContext,
  changed?: Partial<Record<"category" | "product" | "outlet" | "customer" | "table", string[]>>
) {
  const primaryOutletId = context.selectedOutletId ?? context.outletIds[0];
  const [categories, products, outlets, tables, customers, paymentMethods, promos, business, settings] = await Promise.all([
    prisma.category.findMany({
      where: {
        businessId: context.businessId,
        ...(changed?.category ? { id: { in: changed.category } } : {}),
      },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    }),
    prisma.product.findMany({
      where: {
        businessId: context.businessId,
        ...(changed?.product ? { id: { in: changed.product } } : {}),
      },
      include: {
        stocks: primaryOutletId ? { where: { outletId: primaryOutletId } } : false,
        variants: {
          where: { isActive: true },
          select: { id: true, name: true, priceAdjustment: true, sortOrder: true },
          orderBy: { sortOrder: "asc" },
        },
        variantGroups: {
          where: { masterVariant: { isActive: true } },
          include: {
            masterVariant: {
              include: {
                options: {
                  where: { isActive: true },
                  orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
                },
              },
            },
          },
          orderBy: { sortOrder: "asc" },
        },
        toppings: {
          where: { isActive: true },
          select: { id: true, name: true, price: true },
        },
      },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    }),
    prisma.outlet.findMany({
      where: {
        businessId: context.businessId,
        id: { in: context.outletIds },
        ...(changed?.outlet ? { AND: { id: { in: changed.outlet } } } : {}),
      },
      orderBy: { name: "asc" },
    }),
    prisma.table.findMany({
      where: {
        businessId: context.businessId,
        outletId: { in: context.outletIds },
        ...(changed?.table ? { id: { in: changed.table } } : {}),
      },
      orderBy: [{ outlet: { name: "asc" } }, { sortOrder: "asc" }, { name: "asc" }],
    }),
    prisma.customer.findMany({
      where: {
        businessId: context.businessId,
        ...(changed?.customer ? { id: { in: changed.customer } } : {}),
      },
      orderBy: { name: "asc" },
    }),
    prisma.paymentMethod.findMany({
      where: { businessId: context.businessId },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    }),
    prisma.promo.findMany({
      where: { businessId: context.businessId, isActive: true },
      include: {
        bundleItems: {
          include: { product: { select: { name: true } } },
        },
      },
      orderBy: [{ type: "asc" }, { name: "asc" }],
    }),
    prisma.business.findUnique({
      where: { id: context.businessId },
      select: {
        id: true,
        name: true,
        address: true,
        phone: true,
        logo: true,
        taxRate: true,
        serviceRate: true,
      },
    }),
    prisma.businessSettings.findUnique({
      where: { businessId: context.businessId },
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
  ]);

  return {
    categories: categories.map((item) => ({
      id: item.id,
      name: item.name,
      sortOrder: item.sortOrder,
      version: version(item.updatedAt),
      updatedAt: item.updatedAt.getTime(),
      deletedAt: null as number | null,
    })),
    products: products.map((item) => ({
      id: item.id,
      categoryId: item.categoryId,
      name: item.name,
      description: item.description,
      basePrice: Math.round(item.basePrice),
      imageUrl: mobileImageUrl(item.image),
      trackStock: item.trackStock,
      stockQuantity: item.stocks.reduce((sum, stock) => sum + stock.quantity, 0),
      isActive: item.isActive,
      variantGroups: item.variantGroups.map((group) => ({
        id: group.masterVariant.id,
        name: group.masterVariant.name,
        isRequired: group.isRequired,
        sortOrder: group.sortOrder,
        options: group.masterVariant.options.map((option) => ({
          id: option.id,
          name: option.name,
          priceAdjustment: Math.round(option.priceAdjustment),
          isActive: option.isActive,
          sortOrder: option.sortOrder,
        })),
      })),
      variants: item.variants.map((variant) => ({
        id: variant.id,
        name: variant.name,
        priceAdjustment: Math.round(variant.priceAdjustment),
        isActive: true,
        sortOrder: variant.sortOrder,
      })),
      toppings: item.toppings.map((topping) => ({
        id: topping.id,
        name: topping.name,
        price: Math.round(topping.price),
        isActive: true,
      })),
      version: version(item.updatedAt),
      updatedAt: item.updatedAt.getTime(),
      deletedAt: null as number | null,
    })),
    outlets: outlets.map((item) => ({
      id: item.id,
      businessId: item.businessId,
      name: item.name,
      address: item.address,
      isActive: item.isActive,
      version: version(item.updatedAt),
      updatedAt: item.updatedAt.getTime(),
      deletedAt: null as number | null,
    })),
    tables: tables.map((item) => ({
      id: item.id,
      businessId: item.businessId,
      outletId: item.outletId,
      name: item.name,
      capacity: item.capacity,
      isActive: item.isActive,
      sortOrder: item.sortOrder,
      version: version(item.updatedAt),
      updatedAt: item.updatedAt.getTime(),
      deletedAt: null as number | null,
    })),
    customers: customers.map((item) => ({
      id: item.id,
      businessId: item.businessId,
      name: item.name,
      phone: item.phone,
      email: item.email,
      notes: item.notes,
      version: version(item.updatedAt),
      updatedAt: item.updatedAt.getTime(),
      deletedAt: null as number | null,
    })),
    paymentMethods: paymentMethods.map((item) => ({
      id: item.id,
      type: item.type,
      name: item.name,
      isEnabled: item.isEnabled,
      sortOrder: item.sortOrder,
      qrisImage: mobileImageUrl(item.qrisImage),
      qrisNote: item.qrisNote,
      provider: item.provider,
      bankName: item.bankName,
      accountNumber: item.accountNumber,
      accountName: item.accountName,
      walletNumber: item.walletNumber,
      walletName: item.walletName,
      version: version(item.updatedAt),
      updatedAt: item.updatedAt.getTime(),
      deletedAt: null as number | null,
    })),
    promos: promos.map((item) => ({
      id: item.id,
      name: item.name,
      description: item.description,
      type: item.type,
      discountType: item.discountType,
      discountValue: item.discountValue,
      code: item.code,
      minOrderAmount: item.minOrderAmount != null ? Math.round(item.minOrderAmount) : null,
      maxDiscount: item.maxDiscount != null ? Math.round(item.maxDiscount) : null,
      usageLimit: item.usageLimit,
      usageCount: item.usageCount,
      startDate: item.startDate ? item.startDate.getTime() : null,
      endDate: item.endDate ? item.endDate.getTime() : null,
      startHour: item.startHour,
      endHour: item.endHour,
      isActive: item.isActive,
      bundleItems: item.bundleItems.map((b) => ({
        id: b.id,
        productId: b.productId,
        productName: b.product.name,
        requiredQty: b.requiredQty,
        freeQty: b.freeQty,
      })),
      version: version(item.updatedAt),
      updatedAt: item.updatedAt.getTime(),
      deletedAt: null as number | null,
    })),
    business: business
      ? {
          id: business.id,
          name: business.name,
          address: business.address,
          phone: business.phone,
          logoUrl: mobileImageUrl(business.logo),
          taxRate: business.taxRate,
          serviceRate: business.serviceRate,
        }
      : null,
    receiptSettings: settings
      ? {
          header1: settings.receiptHeader1,
          header2: settings.receiptHeader2,
          header3: settings.receiptHeader3,
          footer: settings.receiptFooter,
          showLogo: settings.receiptShowLogo,
          showAddress: settings.receiptShowAddress,
          showPhone: settings.receiptShowPhone,
          showKasir: settings.receiptShowKasir,
          thankYou: settings.receiptThankYou,
          autoPrintReceipt: settings.autoPrintReceipt,
        }
      : null,
  };
}

export function parseCursor(value: string | null) {
  if (!value) return BigInt(0);
  if (!/^\d+$/.test(value)) return null;
  try {
    return BigInt(value);
  } catch {
    return null;
  }
}
