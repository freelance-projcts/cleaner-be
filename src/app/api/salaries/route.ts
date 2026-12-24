import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePermission, apiErrorResponse, ApiError } from "@/lib/api-auth";
import { PERMISSIONS } from "@/lib/permissions";
import { PERIOD_REGEX } from "@/lib/validators";
import { formatSalary, salarySelect } from "@/lib/salary";
import { currentPeriod, previousPeriod } from "@/lib/salary-calc";

/**
 * One branch's employees for one month, each with their salary for that
 * month (or null when none has been saved yet). `period` (YYYY-MM) and
 * `branchId` are required.
 */
export async function GET(req: NextRequest) {
  try {
    await requirePermission(PERMISSIONS.SALARIES_VIEW);
    const { searchParams } = new URL(req.url);
    const period = searchParams.get("period")?.trim() ?? "";
    const branchId = searchParams.get("branchId")?.trim() ?? "";
    if (!PERIOD_REGEX.test(period)) throw new ApiError(400, "period must be a month in YYYY-MM format");
    if (!branchId) throw new ApiError(400, "branchId is required");

    const employees = await prisma.employee.findMany({
      where: { branchId },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      select: {
        id: true,
        epfNo: true,
        serviceNo: true,
        name: true,
        employeeType: true,
        branchId: true,
        salaries: { where: { period }, select: salarySelect },
      },
    });

    return NextResponse.json({
      period,
      items: employees.map(({ salaries, ...employee }) => ({
        employee,
        salary: salaries[0] ? formatSalary(salaries[0]) : null,
      })),
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

/** The exact text the client must send in `confirm` - a guard against clearing by accident. */
const CLEAR_SALARIES_CONFIRMATION = "DELETE ALL SALARIES";

/**
 * Permanently delete old salary records - everything before last month.
 * The current month and last month (in Sri Lanka time) are always kept, e.g.
 * in December, December and November stay and October and older go. Applies
 * to draft and completed salaries alike.
 *
 * Requires the `salaries.clear` permission, which no seeded role holds - grant
 * it in Roles & Permissions only to roles that should have it. The body must
 * be `{ "confirm": "DELETE ALL SALARIES" }`.
 */
export async function DELETE(req: NextRequest) {
  try {
    await requirePermission(PERMISSIONS.SALARIES_CLEAR);
    const body = await req.json().catch(() => ({}));
    if (!body || typeof body !== "object" || body.confirm !== CLEAR_SALARIES_CONFIRMATION) {
      throw new ApiError(400, `To clear old salaries, send { "confirm": "${CLEAR_SALARIES_CONFIRMATION}" }`);
    }
    const current = currentPeriod();
    const keepFrom = previousPeriod(current);
    // "YYYY-MM" strings sort in date order, so lt compares months correctly.
    const { count } = await prisma.salary.deleteMany({ where: { period: { lt: keepFrom } } });
    return NextResponse.json({ ok: true, deleted: count, kept: [keepFrom, current] });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
