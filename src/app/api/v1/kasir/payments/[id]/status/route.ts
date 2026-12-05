import type { NextRequest } from "next/server";
import { apiError, noStoreJson } from "@/lib/mobile-api";
import { authenticateMobile } from "@/lib/mobile-auth";
import { getMobilePaymentStatus } from "@/lib/mobile-orders";

export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  routeContext: { params: Promise<{ id: string }> }
) {
  try {
    const context = await authenticateMobile(request);
    const { id } = await routeContext.params;
    const status = await getMobilePaymentStatus(context, id);
    return noStoreJson({
      ...status,
      serverTime: Date.now(),
    });
  } catch (error) {
    return apiError(error);
  }
}
