"use client";

import { useState } from "react";
import { Sidebar } from "@/components/layout/sidebar";
import { Topbar } from "@/components/layout/topbar";

type OutletOption = {
  id: string;
  name: string;
};

type PlanInfo = {
  name: string;
  displayName: string;
  status: string;
};

function DashboardFooter() {
  return (
    <footer className="border-t border-slate-200 bg-white px-6 py-4">
      <div className="flex flex-col gap-2 text-xs text-slate-400 md:flex-row md:items-center md:justify-between">
        <p className="font-medium text-slate-500">Bayaro POS</p>
        <p>Kelola kasir, inventori, laporan penjualan, dan multi-outlet dalam satu panel.</p>
      </div>
    </footer>
  );
}

export function DashboardShell({
  userName,
  userRole,
  businessName,
  outletName,
  permissions,
  planFeatures,
  outlets,
  activeOutletId,
  plan,
  children,
}: {
  userName: string;
  userRole: string;
  businessName: string;
  outletName: string;
  permissions: string[];
  planFeatures?: string[];
  outlets: OutletOption[];
  activeOutletId: string | null;
  plan?: PlanInfo | null;
  children: React.ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className={`min-h-screen bg-transparent transition-[padding] duration-300 ${collapsed ? "lg:pl-[76px]" : "lg:pl-[240px]"}`}>
      <Sidebar
        collapsed={collapsed}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        permissions={permissions}
        planFeatures={planFeatures}
        businessName={businessName}
        outletName={outletName}
      />
      <div className="flex min-h-screen min-w-0 flex-col">
        <div className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 px-4 py-3 backdrop-blur-md md:px-6">
          <Topbar
            userName={userName}
            userRole={userRole}
            businessName={businessName}
            outletName={outletName}
            collapsed={collapsed}
            outlets={outlets}
            activeOutletId={activeOutletId}
            plan={plan}
            onToggleSidebar={() => {
              if (window.innerWidth >= 1024) {
                setCollapsed((value) => !value);
                return;
              }
              setMobileOpen((value) => !value);
            }}
          />
        </div>
        <main className="flex-1 px-4 py-4 md:px-6 md:py-5">
          {children}
        </main>
        <DashboardFooter />
      </div>
    </div>
  );
}
