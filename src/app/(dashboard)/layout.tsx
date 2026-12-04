import { DashboardShell } from "@/components/layout/dashboard-shell";
import { TourGuide } from "@/components/shared/tour-guide";
import { auth, getBusinessContext } from "@/lib/auth";
import { ALL_PERMISSIONS, getCurrentEmployeePermissions } from "@/lib/permissions";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { GlobalAnnouncementProvider } from "@/components/layout/global-announcement-provider";
import { getActiveOutletId } from "@/lib/outlet-context";
import { Toaster } from "sonner";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();

  if (!session?.user) {
    redirect("/login");
  }

  const ctx = await getBusinessContext(session.user.id!);
  const userName = session.user.name || "User";

  // If no business, redirect to onboarding
  if (!ctx) {
    redirect("/onboarding/business");
  }

  const businessId = ctx.businessId;
  const employee = await prisma.employee.findFirst({
    where: { userId: session.user.id, businessId, isActive: true },
    include: {
      role: true,
      outlets: {
        where: { outlet: { isActive: true } },
        select: { outletId: true },
      },
    },
  });
  const employeePermissions = (employee?.role?.permissions as string[]) ?? [];
  const userRole = employee?.role?.name || (ctx.isBusinessOwner ? "Owner" : "Admin");
  const isOwner = ctx.isBusinessOwner || userRole.toLowerCase() === "owner";
  // Menu sidebar dikendalikan oleh permission Role pengguna agar Admin/Owner
  // tetap dapat mengakses seluruh menu administrasi walaupun memakai paket Starter.
  const permissions = isOwner
    ? ALL_PERMISSIONS
    : employeePermissions.length > 0
      ? employeePermissions
      : ALL_PERMISSIONS;
  const hasCompletedTour = session?.user?.hasCompletedTour ?? true;

  const allOutlets = await prisma.outlet.findMany({
    where: { businessId, isActive: true },
    select: { id: true, name: true, isActive: true },
    orderBy: { createdAt: "asc" },
  });
  const assignedOutletIds = new Set((employee?.outlets ?? []).map((row) => row.outletId));
  const outlets =
    !isOwner && assignedOutletIds.size > 0
      ? allOutlets.filter((o) => assignedOutletIds.has(o.id))
      : allOutlets;

  const cookieOutletId = await getActiveOutletId();
  const activeOutletId = outlets.length === 1 ? outlets[0].id : cookieOutletId;
  const outletName = outlets.find((o) => o.id === activeOutletId)?.name || ctx.businessName;

  // Fetch subscription/plan info
  const subscription = await prisma.subscription.findUnique({
    where: { businessId },
    include: { plan: true },
  });
  const plan = subscription
    ? {
        name: subscription.plan.name,
        displayName: subscription.plan.displayName,
        status: subscription.status,
        trialEndsAt: subscription.trialEndsAt?.toISOString() ?? null,
        currentPeriodEnd: subscription.currentPeriodEnd?.toISOString() ?? null,
      }
    : null;
  const visiblePlanFeatures: string[] = [];

  const pendingRequest = await prisma.paymentRequest.findFirst({
    where: { businessId, status: "PENDING" }
  });
  const hasPendingPayment = !!pendingRequest;

  return (
    <>
      <GlobalAnnouncementProvider plan={plan} businessId={businessId} hasPendingPayment={hasPendingPayment}>
        <DashboardShell
          userName={userName}
          userRole={userRole}
          businessName={ctx.businessName}
          outletName={outletName}
          permissions={permissions}
          planFeatures={visiblePlanFeatures}
          outlets={outlets}
          activeOutletId={activeOutletId}
          plan={plan}
        >
          {children}
        </DashboardShell>
        <TourGuide hasCompletedTour={hasCompletedTour} />
      </GlobalAnnouncementProvider>
      <Toaster position="top-right" />
    </>
  );
}
