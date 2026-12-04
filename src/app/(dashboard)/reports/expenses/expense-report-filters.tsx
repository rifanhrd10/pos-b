"use client";

import { useCallback } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { Button } from "@/components/ui/button";

type OutletOption = {
  id: string;
  name: string;
};

export function ExpenseReportFilters({
  startStr,
  endStr,
  outletId,
  outlets,
}: {
  startStr: string;
  endStr: string;
  outletId: string;
  outlets: OutletOption[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const handleDateChange = useCallback(
    (start: string, end: string) => {
      const params = new URLSearchParams(searchParams.toString());
      params.set("start_date", start);
      params.set("end_date", end);
      params.delete("start");
      params.delete("end");
      router.push(`${pathname}?${params.toString()}`);
    },
    [pathname, router, searchParams],
  );

  function handleOutletChange(nextOutlet: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (nextOutlet && nextOutlet !== "all") {
      params.set("outletId", nextOutlet);
    } else {
      params.delete("outletId");
    }
    router.push(params.toString() ? `${pathname}?${params.toString()}` : pathname);
  }

  function handleReset() {
    router.push(pathname);
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-slate-200 bg-white px-4 py-3 shadow-soft">
      <div className="flex flex-wrap items-center gap-2.5">
        <DateRangePicker
          from={startStr}
          to={endStr}
          onRangeChange={handleDateChange}
          className="w-full sm:w-[240px] min-w-0 text-slate-700"
        />
        <Button
          type="button"
          variant="outline"
          onClick={handleReset}
          className="h-10 rounded-xl border px-3.5 py-2 text-xs font-semibold"
        >
          Reset
        </Button>
      </div>

      {outlets.length > 0 && (
        <div className="relative">
          <select
            value={outletId}
            onChange={(e) => handleOutletChange(e.target.value)}
            aria-label="Filter outlet laporan"
            className="h-10 appearance-none rounded-xl border border-slate-200 bg-white pl-3.5 pr-9 text-sm font-medium text-slate-700 outline-none transition hover:border-slate-300 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
          >
            <option value="all">Semua Outlet</option>
            {outlets.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        </div>
      )}
    </div>
  );
}
