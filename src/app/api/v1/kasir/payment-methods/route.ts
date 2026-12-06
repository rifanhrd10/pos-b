import type { NextRequest } from "next/server";
import { resolvePreviewImageUrl } from "@/lib/image-url";
import { apiError, noStoreJson } from "@/lib/mobile-api";
import { authenticateMobile } from "@/lib/mobile-auth";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

function toAbsoluteMediaUrl(
  rawUrl: string | null | undefined,
  requestOrigin: string
): string | null {
  const normalized = resolvePreviewImageUrl(rawUrl);
  if (!normalized) return null;
  if (/^https?:\/\//i.test(normalized)) return normalized;
  const baseUrl =
    process.env.MOBILE_MEDIA_BASE_URL?.replace(/\/$/, "") || requestOrigin;
  return `${baseUrl}/${normalized.replace(/^\//, "")}`;
}

export async function GET(request: NextRequest) {
  try {
    const context = await authenticateMobile(request);
    const includeDisabled = request.nextUrl.searchParams.get("includeDisabled") === "true";

    const methods = await prisma.paymentMethod.findMany({
      where: {
        businessId: context.businessId,
        ...(includeDisabled ? {} : { isEnabled: true }),
      },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    });

    const origin = request.nextUrl.origin;
    const serialized = methods.map((m) => ({
      id: m.id,
      type: m.type,
      name: m.name,
      isEnabled: m.isEnabled,
      sortOrder: m.sortOrder,
      qrisImage: resolvePreviewImageUrl(m.qrisImage),
      qrisImageUrl: toAbsoluteMediaUrl(m.qrisImage, origin),
      qrisNote: m.qrisNote,
      isDynamicGateway: Boolean(
        m.type === "QRIS_DYNAMIC" && m.apiKey && m.provider && m.provider !== "CUSTOM"
      ),
      provider: m.provider,
      bankName: m.bankName,
      accountNumber: m.accountNumber,
      accountName: m.accountName,
      walletNumber: m.walletNumber,
      walletName: m.walletName,
      updatedAt: m.updatedAt.getTime(),
    }));

    const qrisStatic = serialized.find((m) => m.type === "QRIS_STATIC" && m.isEnabled) ?? null;

    return noStoreJson({
      paymentMethods: serialized,
      qrisStatic: qrisStatic
        ? {
            id: qrisStatic.id,
            name: qrisStatic.name,
            qrisImage: qrisStatic.qrisImage,
            qrisImageUrl: qrisStatic.qrisImageUrl,
            qrisNote: qrisStatic.qrisNote,
          }
        : null,
      serverTime: Date.now(),
    });
  } catch (error) {
    return apiError(error);
  }
}
