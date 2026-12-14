import type { NextRequest } from "next/server";
import { z } from "zod";
import { apiError, MobileApiError, noStoreJson } from "@/lib/mobile-api";
import { authenticateMobile } from "@/lib/mobile-auth";
import {
  cancelTransactionOrder,
  OrderCancellationError,
} from "@/lib/order-cancellation";

export const runtime = "nodejs";

const voidSchema = z.object({
  reason: z.string().trim().min(3, "Alasan pembatalan minimal 3 karakter").max(300),
});

export async function POST(
  request: NextRequest,
  routeContext: { params: Promise<{ id: string }> }
) {
  try {
    const context = await authenticateMobile(request);
    const roleName = context.employee.role.name.toLowerCase();
    const canVoid =
      roleName === "owner" ||
      roleName === "admin" ||
      context.permissions.includes("pos.void");

    if (!canVoid) {
      throw new MobileApiError(
        403,
        "VOID_PERMISSION_DENIED",
        "Akun ini tidak memiliki izin (pos.void) untuk membatalkan transaksi"
      );
    }

    const parsed = voidSchema.safeParse(await request.json());
    if (!parsed.success) {
      throw new MobileApiError(
        422,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Alasan pembatalan tidak valid",
        parsed.error.flatten()
      );
    }

    const { id } = await routeContext.params;
    const result = await cancelTransactionOrder({
      orderId: id,
      businessId: context.businessId,
      reason: parsed.data.reason,
      actorUserId: context.userId,
      actorEmployeeId: context.employeeId,
      actorName: context.employee.name || context.user.name,
      allowedOutletIds: context.outletIds,
      source: "MOBILE_API",
    });

    return noStoreJson({
      ...result,
      serverTime: Date.now(),
    });
  } catch (error) {
    if (error instanceof OrderCancellationError) {
      return apiError(new MobileApiError(error.status, error.code, error.message));
    }
    return apiError(error);
  }
}
