import type { NextRequest } from "next/server";
import { apiError, MobileApiError, noStoreJson } from "@/lib/mobile-api";
import { authenticateMobile } from "@/lib/mobile-auth";
import { resolveMobileOutletId } from "@/lib/mobile-expenses";
import {
  getMobileTableStatusesAndHolds,
  upsertDraftOrderSchema,
  upsertMobileDraftOrder,
} from "@/lib/mobile-orders";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const context = await authenticateMobile(request);
    const outletId = resolveMobileOutletId(
      context,
      request.nextUrl.searchParams.get("outletId")
    );
    const data = await getMobileTableStatusesAndHolds(context, outletId);
    return noStoreJson({
      outletId: data.outletId,
      heldOrders: data.heldOrders,
      serverTime: Date.now(),
    });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const context = await authenticateMobile(request);
    const parsed = upsertDraftOrderSchema.safeParse(await request.json());
    if (!parsed.success) {
      throw new MobileApiError(
        422,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Payload simpan pesanan tidak valid",
        parsed.error.flatten()
      );
    }

    const outletId = resolveMobileOutletId(context, parsed.data.outletId);
    const saved = await upsertMobileDraftOrder(context, outletId, parsed.data);
    return noStoreJson(
      {
        ...saved,
        serverTime: Date.now(),
      },
      parsed.data.orderId ? 200 : 201
    );
  } catch (error) {
    return apiError(error);
  }
}
