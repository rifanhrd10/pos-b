import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiError, MobileApiError, noStoreJson } from "@/lib/mobile-api";
import { authenticateMobile } from "@/lib/mobile-auth";
import { validateMobilePromo } from "@/lib/mobile-promo";

export const runtime = "nodejs";

const validateSchema = z.object({
  promoId: z.string().trim().min(1).max(200).optional(),
  code: z.string().trim().min(1).max(100).optional(),
  subtotal: z.coerce.number().nonnegative().max(Number.MAX_SAFE_INTEGER),
  items: z
    .array(
      z.object({
        productId: z.string().min(1).max(200),
        quantity: z.coerce.number().int().positive().max(100_000),
      })
    )
    .max(500)
    .optional(),
});

export async function POST(request: NextRequest) {
  try {
    const context = await authenticateMobile(request);
    const parsed = validateSchema.safeParse(await request.json());
    if (!parsed.success) {
      throw new MobileApiError(
        422,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Payload validasi promo tidak valid",
        parsed.error.flatten()
      );
    }

    const result = await validateMobilePromo(context, parsed.data);
    return noStoreJson({
      ...result,
      serverTime: Date.now(),
    });
  } catch (error) {
    return apiError(error);
  }
}
