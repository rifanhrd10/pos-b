import type { NextRequest } from "next/server";
import { apiError, MobileApiError, noStoreJson } from "@/lib/mobile-api";
import { authenticateMobile } from "@/lib/mobile-auth";
import { jakartaDateKey } from "@/lib/mobile-shift";
import {
  getExpenseReportData,
  jakartaDayRange,
  serializeExpenseForMobile,
} from "@/lib/expenses";
import { resolveMobileOutletId } from "@/lib/mobile-expenses";

export async function GET(request: NextRequest) {
  try {
    const context = await authenticateMobile(request);
    const sp = request.nextUrl.searchParams;

    const outletId = resolveMobileOutletId(context, sp.get("outletId"));
    const search = sp.get("search") ?? undefined;
    const dateParam = sp.get("date");

    const todayKey = jakartaDateKey(new Date());
    const defaultStart = jakartaDateKey(new Date(Date.now() - 6 * 24 * 60 * 60 * 1000));

    const startStr = dateParam ?? sp.get("startDate") ?? defaultStart;
    const endStr = dateParam ?? sp.get("endDate") ?? todayKey;

    if (!/^\d{4}-\d{2}-\d{2}$/.test(startStr) || !/^\d{4}-\d{2}-\d{2}$/.test(endStr)) {
      throw new MobileApiError(422, "INVALID_DATE", "Format tanggal harus YYYY-MM-DD");
    }

    const { start, end } = jakartaDayRange(startStr, endStr);
    const report = await getExpenseReportData({
      businessId: context.businessId,
      outletId,
      startDate: start,
      endDate: end,
      search,
    });

    return noStoreJson({
      filters: {
        outletId,
        startDate: startStr,
        endDate: endStr,
        search: search ?? null,
      },
      summary: report.summary,
      dailyBreakdown: report.dailyBreakdown,
      byOutlet: report.byOutlet,
      items: report.items.map(serializeExpenseForMobile),
      serverTime: Date.now(),
    });
  } catch (error) {
    return apiError(error);
  }
}
