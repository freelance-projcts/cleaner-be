import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePermission, apiErrorResponse, ApiError } from "@/lib/api-auth";
import { PERMISSIONS } from "@/lib/permissions";
import { PERIOD_REGEX } from "@/lib/validators";

/**
 * Per-branch progress for one month: employees, how many salaries are draft /
 * completed, and the total net salary saved so far. Employees are counted in
 * their current branch.
 */
export async function GET(req: NextRequest) {
  try {
    await requirePermission(PERMISSIONS.SALARIES_VIEW);
    const period = new URL(req.url).searchParams.get("period")?.trim() ?? "";
    if (!PERIOD_REGEX.test(period)) throw new ApiError(400, "period must be a month in YYYY-MM format");

    const [branches, salaries] = await Promise.all([
      prisma.branch.findMany({
        orderBy: { name: "asc" },
        select: { id: true, name: true, city: true, _count: { select: { employees: true } } },
      }),
      prisma.salary.findMany({
        where: { period },
        select: { status: true, netSalary: true, employee: { select: { branchId: true } } },
      }),
    ]);

    const byBranch = new Map<string, { drafts: number; completed: number; totalNet: number }>();
    for (const s of salaries) {
      const b = byBranch.get(s.employee.branchId) ?? { drafts: 0, completed: 0, totalNet: 0 };
      if (s.status === "COMPLETED") b.completed++;
      else b.drafts++;
      // Sum in cents so many additions don't drift.
      b.totalNet = Math.round(b.totalNet * 100 + s.netSalary.toNumber() * 100) / 100;
      byBranch.set(s.employee.branchId, b);
    }

    return NextResponse.json({
      period,
      items: branches.map((b) => ({
        branch: { id: b.id, name: b.name, city: b.city },
        employees: b._count.employees,
        ...(byBranch.get(b.id) ?? { drafts: 0, completed: 0, totalNet: 0 }),
      })),
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
