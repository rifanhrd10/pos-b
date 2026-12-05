import type { NextRequest } from "next/server";
import { apiError, noStoreJson } from "@/lib/mobile-api";
import { authenticateMobile } from "@/lib/mobile-auth";
import { resolveMobileOutletId } from "@/lib/mobile-expenses";
import { getMobileTableStatusesAndHolds } from "@/lib/mobile-orders";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const context = await authenticateMobile(request);
    const outletId = resolveMobileOutletId(
      context,
      request.nextUrl.searchParams.get("outletId")
    );
    const result = await getMobileTableStatusesAndHolds(context, outletId);
    return noStoreJson({
      ...result,
      serverTime: Date.now(),
    });
  } catch (error) {
    return apiError(error);
  }
}
