import type { NextRequest } from "next/server";
import { apiError, noStoreJson } from "@/lib/mobile-api";
import { authenticateMobile } from "@/lib/mobile-auth";
import { getMobileOrderHistoryDetail } from "@/lib/mobile-history";

export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  contextRoute: { params: Promise<{ id: string }> }
) {
  try {
    const context = await authenticateMobile(request);
    const { id } = await contextRoute.params;
    const detail = await getMobileOrderHistoryDetail(context, id);
    return noStoreJson({
      ...detail,
      serverTime: Date.now(),
    });
  } catch (error) {
    return apiError(error);
  }
}
