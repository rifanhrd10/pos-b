import type { NextRequest } from "next/server";
import { apiError, noStoreJson } from "@/lib/mobile-api";
import { authenticateMobile } from "@/lib/mobile-auth";
import { confirmMobileQrisPayment } from "@/lib/mobile-orders";

export const runtime = "nodejs";

export async function POST(
  request: NextRequest,
  routeContext: { params: Promise<{ id: string }> }
) {
  try {
    const context = await authenticateMobile(request);
    const { id } = await routeContext.params;
    const result = await confirmMobileQrisPayment(context, id);
    return noStoreJson({
      ...result,
      serverTime: Date.now(),
    });
  } catch (error) {
    return apiError(error);
  }
}
