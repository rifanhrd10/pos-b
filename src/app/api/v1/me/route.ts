import type { NextRequest } from "next/server";
import { apiError, noStoreJson } from "@/lib/mobile-api";
import { authenticateMobile } from "@/lib/mobile-auth";
import { prisma } from "@/lib/prisma";

export async function GET(request: NextRequest) {
  try {
    const context = await authenticateMobile(request);
    const [business, settings] = await Promise.all([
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

    return noStoreJson({
      id: context.user.id,
      businessId: context.businessId,
      employeeId: context.employeeId,
      name: context.employee.name || context.user.name,
      email: context.user.email,
      role: context.employee.role.name,
      permissions: context.permissions,
      outlets: context.employee.outlets
        .filter((row) => row.outlet.isActive)
        .map((row) => row.outlet),
      business: business
        ? {
            id: business.id,
            name: business.name,
            address: business.address,
            phone: business.phone,
            logoUrl: business.logo,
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
    });
  } catch (error) {
    return apiError(error);
  }
}
