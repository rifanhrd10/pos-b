import type { NextRequest } from "next/server";
import { apiError, noStoreJson } from "@/lib/mobile-api";
import { authenticateMobile } from "@/lib/mobile-auth";
import { getMobileOrderHistoryDetail } from "@/lib/mobile-history";
import { cancelMobileDraftOrder } from "@/lib/mobile-orders";

export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  routeContext: { params: Promise<{ id: string }> }
) {
  try {
    const context = await authenticateMobile(request);
    const { id } = await routeContext.params;
    const detail = await getMobileOrderHistoryDetail(context, id);
    return noStoreJson({
      ...detail,
      serverTime: Date.now(),
    });
  } catch (error) {
    return apiError(error);
  }
}

export async function DELETE(
  request: NextRequest,
  routeContext: { params: Promise<{ id: string }> }
) {
  try {
    const context = await authenticateMobile(request);
    const { id } = await routeContext.params;
    const result = await cancelMobileDraftOrder(context, id);
    return noStoreJson({
      ...result,
      serverTime: Date.now(),
    });
  } catch (error) {
    return apiError(error);
  }
}
