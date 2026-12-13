import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePermission, apiErrorResponse, ApiError } from "@/lib/api-auth";
import { PERMISSIONS } from "@/lib/permissions";
import { PERIOD_REGEX } from "@/lib/validators";
import { formatSalary, salarySelect } from "@/lib/salary";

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
