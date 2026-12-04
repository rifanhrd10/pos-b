import { auth } from "@/lib/auth";
import { getActiveOutletId, getKasirEmployeeId, getKasirOutletId } from "@/lib/outlet-context";
import { prisma } from "@/lib/prisma";

export async function resolveKasirSessionContext() {
  const [cookieEmployeeId, cookieOutletId, activeOutletId, session] = await Promise.all([
    getKasirEmployeeId(),
    getKasirOutletId(),
    getActiveOutletId(),
    auth(),
  ]);

  const isSessionMode = Boolean(session?.user?.id);
  const isKasirCookieMode = Boolean(cookieEmployeeId && cookieOutletId);

  let employee = null;
  if (cookieEmployeeId) {
    employee = await prisma.employee.findFirst({
      where: { id: cookieEmployeeId, isActive: true },
      include: {
        role: true,
        business: { select: { id: true, ownerId: true } },
        outlets: {
          where: { outlet: { isActive: true } },
          include: { outlet: true },
        },
      },
    });
  }

  if (!employee && session?.user?.id) {
    employee = await prisma.employee.findFirst({
      where: { userId: session.user.id, isActive: true },
      include: {
        role: true,
        business: { select: { id: true, ownerId: true } },
        outlets: {
          where: { outlet: { isActive: true } },
          include: { outlet: true },
        },
      },
    });
  }

  if (!employee) {
    return {
      isSessionMode,
      isKasirCookieMode,
      employee: null,
      outlets: [],
      resolvedOutletId: null as string | null,
    };
  }

  let availableOutlets = employee.outlets.map((row) => row.outlet);
  const canAccessAllBusinessOutlets =
    employee.role.name.toLowerCase() === "owner" ||
    employee.role.permissions.includes("outlets.manage") ||
    (session?.user?.id != null && employee.business.ownerId === session.user.id);

  if (availableOutlets.length === 0 && canAccessAllBusinessOutlets) {
    availableOutlets = await prisma.outlet.findMany({
      where: { businessId: employee.businessId, isActive: true },
      orderBy: { createdAt: "asc" },
    });
  }

  const outletIdSet = new Set(availableOutlets.map((o) => o.id));
  let resolvedOutletId: string | null = null;

  if (cookieOutletId && outletIdSet.has(cookieOutletId)) {
    resolvedOutletId = cookieOutletId;
  } else if (activeOutletId && outletIdSet.has(activeOutletId)) {
    resolvedOutletId = activeOutletId;
  } else if (availableOutlets.length === 1) {
    resolvedOutletId = availableOutlets[0].id;
  }

  return {
    isSessionMode,
    isKasirCookieMode,
    employee,
    outlets: availableOutlets,
    resolvedOutletId,
  };
}
