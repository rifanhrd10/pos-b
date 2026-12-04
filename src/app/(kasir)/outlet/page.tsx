import { redirect } from "next/navigation";
import { resolveKasirSessionContext } from "@/lib/kasir-context";
import { OutletSelector } from "./outlet-selector";

export const dynamic = "force-dynamic";

export default async function OutletPage() {
  const ctx = await resolveKasirSessionContext();

  if (!ctx.isKasirCookieMode && !ctx.isSessionMode) {
    redirect("/login");
  }

  if (!ctx.employee) {
    redirect(ctx.isSessionMode ? "/dashboard" : "/kasir/enter");
  }

  if (ctx.outlets.length === 0) {
    redirect(ctx.isSessionMode ? "/outlets" : "/kasir/enter");
  }

  if (ctx.outlets.length === 1) {
    redirect("/pos");
  }

  return (
    <OutletSelector
      employeeName={ctx.employee.name}
      outlets={ctx.outlets}
    />
  );
}
