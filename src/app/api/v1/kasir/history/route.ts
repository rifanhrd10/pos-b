import type { NextRequest } from "next/server";
import { apiError, MobileApiError, noStoreJson } from "@/lib/mobile-api";
import { authenticateMobile } from "@/lib/mobile-auth";
import { resolveMobileOutletId } from "@/lib/mobile-expenses";
import {
  type MobileHistoryScope,
  queryMobileOrderHistory,
} from "@/lib/mobile-history";

export const runtime = "nodejs";

function parseScope(raw: string | null): MobileHistoryScope {
  if (!raw) return "TODAY";
  const upper = raw.trim().toUpperCase();
  if (upper === "SHIFT" || upper === "TODAY" || upper === "ALL") {
    return upper;
  }
  throw new MobileApiError(
    422,
    "INVALID_SCOPE",
    "Parameter scope harus SHIFT, TODAY, atau ALL"
  );
}

export async function GET(request: NextRequest) {
  try {
    const context = await authenticateMobile(request);
    const sp = request.nextUrl.searchParams;

    const outletId = resolveMobileOutletId(context, sp.get("outletId"));
    const scope = parseScope(sp.get("scope"));
    const sessionId = sp.get("sessionId") ?? undefined;
    const method = sp.get("method") ?? undefined;
    const search = sp.get("search") ?? undefined;
    const date = sp.get("date") ?? undefined;
    const startDate = sp.get("startDate") ?? undefined;
    const endDate = sp.get("endDate") ?? undefined;

    const limitRaw = Number(sp.get("limit") ?? 50);
    const offsetRaw = Number(sp.get("offset") ?? 0);
    const limit = Number.isFinite(limitRaw)
      ? Math.min(Math.max(Math.trunc(limitRaw), 1), 200)
      : 50;
    const offset = Number.isFinite(offsetRaw)
      ? Math.max(Math.trunc(offsetRaw), 0)
      : 0;

    const data = await queryMobileOrderHistory(context, {
      outletId,
      scope,
      sessionId,
      method,
      search,
      date,
      startDate,
      endDate,
      limit,
      offset,
    });

    return noStoreJson({
      ...data,
      serverTime: Date.now(),
    });
  } catch (error) {
    return apiError(error);
  }
}
