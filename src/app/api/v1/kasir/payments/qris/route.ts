import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiError, MobileApiError, noStoreJson } from "@/lib/mobile-api";
import { authenticateMobile } from "@/lib/mobile-auth";
import { resolveMobileOutletId } from "@/lib/mobile-expenses";
import {
  createMobileQrisCharge,
  upsertDraftOrderSchema,
} from "@/lib/mobile-orders";

export const runtime = "nodejs";

const chargeSchema = z.object({
  orderId: z.string().min(1).max(200).optional(),
  paymentMethodId: z.string().min(1).max(200).optional(),
  referenceNo: z.string().trim().max(200).optional(),
  outletId: z.string().min(1).max(200).optional(),
  draft: upsertDraftOrderSchema.optional(),
});

export async function POST(request: NextRequest) {
  try {
    const context = await authenticateMobile(request);
    const body = await request.json();
    const parsed = chargeSchema.safeParse(body);
    if (!parsed.success) {
      throw new MobileApiError(
        422,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Payload pembayaran QRIS tidak valid",
        parsed.error.flatten()
      );
    }

    const outletId = resolveMobileOutletId(
      context,
      parsed.data.outletId ?? parsed.data.draft?.outletId
    );
    const result = await createMobileQrisCharge(context, {
      orderId: parsed.data.orderId,
      paymentMethodId: parsed.data.paymentMethodId,
      referenceNo: parsed.data.referenceNo,
      outletId,
      draftPayload: parsed.data.draft,
    });

    return noStoreJson({
      ...result,
      serverTime: Date.now(),
    });
  } catch (error) {
    return apiError(error);
  }
}
