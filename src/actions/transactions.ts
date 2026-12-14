"use server";

import { revalidatePath } from "next/cache";
import { auth, getBusinessContext } from "@/lib/auth";
import {
  cancelTransactionOrder,
  OrderCancellationError,
} from "@/lib/order-cancellation";
import { prisma } from "@/lib/prisma";

export async function cancelTransactionAction(
  orderId: string,
  reason: string
): Promise<
  | {
      ok: true;
      orderNumber: string;
      restoredStockQty: number;
    }
  | { ok: false; error: string }
> {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return { ok: false, error: "Sesi login tidak valid" };
    }

    const ctx = await getBusinessContext(session.user.id);
    if (!ctx) {
      return { ok: false, error: "Bisnis tidak ditemukan" };
    }

    const employee = await prisma.employee.findFirst({
      where: { userId: session.user.id, businessId: ctx.businessId, isActive: true },
      include: {
        role: { select: { name: true, permissions: true } },
        outlets: {
          where: { outlet: { isActive: true } },
          select: { outletId: true },
        },
      },
    });

    const roleName = employee?.role?.name?.toLowerCase() ?? "";
    const isOwnerOrAdmin =
      ctx.isBusinessOwner || roleName === "owner" || roleName === "admin";
    const permissions = (employee?.role?.permissions as string[]) ?? [];

    if (!isOwnerOrAdmin && !permissions.includes("pos.void")) {
      return {
        ok: false,
        error: "Anda tidak memiliki izin (pos.void) untuk membatalkan transaksi",
      };
    }

    const assignedOutletIds = (employee?.outlets ?? []).map((row) => row.outletId);
    const allowedOutletIds =
      !ctx.isBusinessOwner && roleName !== "owner" && assignedOutletIds.length > 0
        ? assignedOutletIds
        : null;

    const result = await cancelTransactionOrder({
      orderId,
      businessId: ctx.businessId,
      reason,
      actorUserId: session.user.id,
      actorEmployeeId: employee?.id ?? null,
      actorName: employee?.name || session.user.name || "Admin",
      allowedOutletIds,
      source: "ADMIN_WEB",
    });

    revalidatePath("/reports/sales/transactions");
    revalidatePath("/reports/sales");
    revalidatePath("/reports/cashier");
    revalidatePath("/reports/products");
    revalidatePath("/shifts");
    revalidatePath("/dashboard");
    revalidatePath("/inventory");

    return {
      ok: true,
      orderNumber: result.orderNumber,
      restoredStockQty: result.restoredStockQty,
    };
  } catch (error) {
    if (error instanceof OrderCancellationError) {
      return { ok: false, error: error.message };
    }
    console.error("cancelTransactionAction error:", error);
    return { ok: false, error: "Gagal membatalkan transaksi" };
  }
}
