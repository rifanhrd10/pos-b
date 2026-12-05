import { redirect } from "next/navigation";
import { getActiveSession } from "@/actions/kasir";
import { resolveKasirSessionContext } from "@/lib/kasir-context";
import { LaporanPanel } from "@/components/kasir/laporan-panel";

export const dynamic = "force-dynamic";

export default async function LaporanPage() {
  const ctx = await resolveKasirSessionContext();
  if (!ctx.isKasirCookieMode && !ctx.isSessionMode) {
    redirect("/kasir/enter");
  }
  if (!ctx.employee || !ctx.resolvedOutletId) {
    redirect(ctx.isSessionMode ? "/outlet" : "/kasir/enter");
  }

  const activeSession = await getActiveSession(ctx.employee.id, ctx.resolvedOutletId);
  if (!activeSession) redirect("/pos");

  const activeOutlet = ctx.outlets.find((o) => o.id === ctx.resolvedOutletId);

  return (
    <div className="flex flex-col h-screen bg-slate-900">
      <div className="bg-slate-800 border-b border-slate-700 px-6 py-4 flex items-center justify-between">
        <h1 className="text-slate-50 font-bold">Laporan Shift</h1>
        <a
          href="/pos"
          className="text-blue-400 hover:text-blue-300 text-sm transition-colors"
        >
          ← Kembali ke POS
        </a>
      </div>
      <div className="flex-1 overflow-y-auto p-6">
        <LaporanPanel
          sessionId={activeSession.id}
          outletId={ctx.resolvedOutletId}
          kasirName={ctx.employee.name}
          outletName={activeOutlet?.name ?? "Outlet"}
        />
      </div>
    </div>
  );
}
