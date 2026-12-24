import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePermission, apiErrorResponse, ApiError } from "@/lib/api-auth";
import { PERMISSIONS } from "@/lib/permissions";
import { genders, normalizeEnumParam, PERIOD_REGEX, salaryStatuses } from "@/lib/validators";
import { getSearch } from "@/lib/pagination";
import { formatSalary, salarySelect } from "@/lib/salary";
import type { Prisma } from "@prisma/client";

const sortFields = ["name", "epfNo", "serviceNo", "period", "netSalary", "updatedAt"] as const;
type SortField = (typeof sortFields)[number];

/**
 * Every saved salary with its employee - no pagination. Filters:
 *  - search: employee name / EPF No / Service No / NIC / mobile (as on the employee list)
 *  - branchId, gender, employeeType (code): the employee's current values
 *  - period (YYYY-MM), status (DRAFT / COMPLETED)
 *  - sortBy (name, epfNo, serviceNo, period, netSalary, updatedAt) + sortOrder (asc / desc)
 */
export async function GET(req: NextRequest) {
  try {
    await requirePermission(PERMISSIONS.SALARIES_VIEW);

    const { searchParams } = new URL(req.url);
    const search = getSearch(searchParams);
    const branchId = searchParams.get("branchId")?.trim() || undefined;
    const employeeType = searchParams.get("employeeType")?.trim() || undefined;
    const period = searchParams.get("period")?.trim() || undefined;
    const gender = normalizeEnumParam(searchParams.get("gender"), genders);
    const status = normalizeEnumParam(searchParams.get("status"), salaryStatuses);
    if (period && !PERIOD_REGEX.test(period)) throw new ApiError(400, "period must be a month in YYYY-MM format");

    const sortByParam = searchParams.get("sortBy") ?? "period";
    const sortBy: SortField = (sortFields as readonly string[]).includes(sortByParam)
      ? (sortByParam as SortField)
      : "period";
    const sortOrderParam = searchParams.get("sortOrder");
    const defaultOrder: Prisma.SortOrder = sortBy === "period" || sortBy === "updatedAt" ? "desc" : "asc";
    const sortOrder: Prisma.SortOrder =
      sortOrderParam === "asc" || sortOrderParam === "desc" ? sortOrderParam : defaultOrder;

    // An unknown gender/status can't match anything.
    if (gender.invalid || status.invalid) return NextResponse.json({ items: [], total: 0 });

    const employeeWhere: Prisma.EmployeeWhereInput = {};
    if (search) {
      employeeWhere.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { epfNo: { contains: search, mode: "insensitive" } },
        { serviceNo: { contains: search, mode: "insensitive" } },
        { nic: { contains: search, mode: "insensitive" } },
        { mobileNumber: { contains: search } },
      ];
    }
    if (branchId) employeeWhere.branchId = branchId;
    if (gender.value) employeeWhere.gender = gender.value;
    if (employeeType) employeeWhere.employeeType = employeeType.toUpperCase();

    const where: Prisma.SalaryWhereInput = { employee: employeeWhere };
    if (period) where.period = period;
    if (status.value) where.status = status.value;

    const orderBy: Prisma.SalaryOrderByWithRelationInput[] =
      sortBy === "name" || sortBy === "epfNo" || sortBy === "serviceNo"
        ? [{ employee: { [sortBy]: sortOrder } }, { period: "desc" }]
        : [{ [sortBy]: sortOrder }, { employee: { name: "asc" } }];

    const salaries = await prisma.salary.findMany({
      where,
      orderBy: [...orderBy, { id: "asc" }],
      select: {
        ...salarySelect,
        employee: {
          select: {
            id: true,
            epfNo: true,
            serviceNo: true,
            name: true,
            nic: true,
            gender: true,
            employeeType: true,
            branch: { select: { id: true, name: true, city: true } },
          },
        },
      },
    });

    const items = salaries.map(({ employee, ...salary }) => ({ ...formatSalary(salary), employee }));
    return NextResponse.json({ items, total: items.length });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
