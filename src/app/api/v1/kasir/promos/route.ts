import type { NextRequest } from "next/server";
import { apiError, MobileApiError, noStoreJson } from "@/lib/mobile-api";
import { authenticateMobile } from "@/lib/mobile-auth";
import { queryMobilePromos } from "@/lib/mobile-promo";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const context = await authenticateMobile(request);
    const sp = request.nextUrl.searchParams;

    const subtotalParam = sp.get("subtotal");
    let subtotal: number | undefined;
    if (subtotalParam !== null && subtotalParam !== "") {
      const parsed = Number(subtotalParam);
      if (!Number.isFinite(parsed) || parsed < 0) {
        throw new MobileApiError(422, "INVALID_SUBTOTAL", "Nilai subtotal tidak valid");
      }
      subtotal = parsed;
    }

    const includeIneligible = sp.get("includeIneligible") !== "false";
    const promos = await queryMobilePromos(context, {
      subtotal,
      includeIneligible,
    });

    return noStoreJson({
      promos,
      serverTime: Date.now(),
    });
  } catch (error) {
    return apiError(error);
  }
}
