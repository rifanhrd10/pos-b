"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { X, Store } from "lucide-react";
import { navItems, navSections } from "@/lib/nav";
import { cn } from "@/lib/utils";
import { BayaroLogo } from "@/components/shared/logo";
import { Badge } from "@/components/ui/badge";

const TOUR_MAP: Record<string, string> = {
  "/dashboard": "dashboard",
  "/employees": "employees",
  "/outlets": "outlets",
  "/settings": "settings",
};

function SidebarContent({ collapsed, permissions, planFeatures, businessName, outletName }: { collapsed: boolean; permissions: string[]; planFeatures?: string[]; businessName: string; outletName: string }) {
  const pathname = usePathname();
  const visibleItems = navItems.filter((item) => {
    // Must have role permission
    if (item.permission && !permissions.includes(item.permission)) return false;
    // Must have plan feature (if planFeatures provided)
    if (planFeatures && planFeatures.length > 0 && item.permission) {
      const coveredByPlan = planFeatures.includes(item.permission)
        || (item.permission === "pos.close_shift" && planFeatures.includes("shift.access"));
      if (!coveredByPlan) return false;
    }
    return true;
  });
  const itemMap = new Map(visibleItems.map((item) => [item.href, item]));

  return (
    <div className={cn("flex h-full flex-col bg-[#071a49] pt-3 text-white transition-all duration-300", collapsed ? "px-2.5 pb-6" : "px-3.5 pb-6")}>
      <div className={cn("flex min-h-[52px] items-center", collapsed ? "justify-center" : "justify-start px-1.5")}>
        <BayaroLogo dark={!collapsed} compact={collapsed} white />
      </div>

      {!collapsed && (
        <div className="mb-4 mt-1 px-1">
          <div className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/5 p-2.5 transition hover:bg-white/10">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-inner">
              <Store size={15} />
            </div>
            <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
              <p className="truncate text-[13px] font-semibold text-white">{businessName}</p>
              <p className="truncate text-[11px] text-blue-200/75">
                {outletName && outletName !== businessName ? outletName : "Pusat"}
              </p>
            </div>
          </div>
        </div>
      )}

      {collapsed && (
        <div className="mb-4 mt-2 flex justify-center border-b border-white/10 pb-4">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-inner" title={businessName}>
            <Store size={16} />
          </div>
        </div>
      )}

      <div className="flex-1 space-y-4 overflow-y-auto pr-0.5 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
        {navSections.map((section) => {
          const sectionItems = section.items.filter((href) => itemMap.has(href));
          if (sectionItems.length === 0) return null;

          return (
            <div key={section.label}>
              {!collapsed && (
                <div className="mb-1.5 px-2">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-blue-300/70">
                    {section.label}
                  </p>
                </div>
              )}

              <nav className={cn("space-y-0.5", !collapsed && "pl-3")}>
                  {sectionItems.map((href) => {
                    const item = itemMap.get(href);
                    if (!item) return null;
                    const Icon = item.icon;
                    const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        {...(TOUR_MAP[item.href] ? { "data-tour": TOUR_MAP[item.href] } : {})}
                        className={cn(
                          "flex rounded-xl text-[13px] font-medium transition-colors",
                          collapsed ? "justify-center px-2 py-2.5" : "items-center justify-between px-2.5 py-2",
                          active
                            ? "bg-white font-semibold text-[#071a49] shadow-sm"
                            : "text-blue-100/85 hover:bg-white/8 hover:text-white",
                        )}
                        title={collapsed ? item.label : undefined}
                      >
                        <span className={cn("flex min-w-0 items-center", collapsed ? "justify-center" : "gap-2.5")}>
                          <Icon size={17} className="shrink-0" />
                          {!collapsed ? <span className="truncate">{item.label}</span> : null}
                        </span>
                        {!collapsed && item.badge ? <Badge tone="info">{item.badge}</Badge> : null}
                      </Link>
                    );
                  })}
                </nav>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function Sidebar({
  collapsed,
  mobileOpen,
  onCloseMobile,
  permissions,
  planFeatures,
  businessName,
  outletName,
}: {
  collapsed: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  permissions: string[];
  planFeatures?: string[];
  businessName: string;
  outletName: string;
}) {
  return (
    <>
      <aside className={cn("fixed inset-y-0 left-0 hidden h-screen border-r border-[#0c2159]/80 bg-[#071a49] transition-[width] duration-300 lg:block", collapsed ? "w-[76px]" : "w-[240px]")}>
        <SidebarContent collapsed={collapsed} permissions={permissions} planFeatures={planFeatures} businessName={businessName} outletName={outletName} />
      </aside>
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 bg-slate-950/40 lg:hidden">
          <div className="h-full w-[86%] max-w-sm">
            <div className="relative h-full">
              <button
                className="absolute right-4 top-4 z-10 inline-flex rounded-full bg-white p-2 text-slate-700"
                onClick={onCloseMobile}
                aria-label="Tutup menu"
              >
                <X size={18} />
              </button>
              <SidebarContent collapsed={false} permissions={permissions} planFeatures={planFeatures} businessName={businessName} outletName={outletName} />
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
