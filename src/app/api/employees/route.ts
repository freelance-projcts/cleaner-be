import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePermission, apiErrorResponse, parseBody } from "@/lib/api-auth";
import { PERMISSIONS } from "@/lib/permissions";
import { employeeCreateSchema, genders, normalizeEnumParam } from "@/lib/validators";
import { getPagination, getSearch, paginated } from "@/lib/pagination";
import {
  employeeSelect,
  employeeSortFields,
  EmployeeSortField,
  assertBranchExists,
  assertEmployeeIdentifiersUnique,
  resolveEmployeeType,
} from "@/lib/employees";
import type { Prisma } from "@prisma/client";

/**
 * List employees - search (name / EPF No / Service No / NIC / mobile),
 * `branchId`, `gender` and `employeeType` filters, `sortBy` (name, epfNo, serviceNo,
 * appointDate, createdAt) + `sortOrder` (asc/desc), server-side pagination.
 */
export async function GET(req: NextRequest) {
  try {
    await requirePermission(PERMISSIONS.EMPLOYEES_VIEW);

    const { searchParams } = new URL(req.url);
    const search = getSearch(searchParams);
    const branchId = searchParams.get("branchId")?.trim() || undefined;
    const gender = normalizeEnumParam(searchParams.get("gender"), genders);
    const employeeType = searchParams.get("employeeType")?.trim() || undefined;
    const pagination = getPagination(searchParams);

    const sortByParam = searchParams.get("sortBy") ?? "createdAt";
    const sortBy: EmployeeSortField = (employeeSortFields as readonly string[]).includes(sortByParam)
      ? (sortByParam as EmployeeSortField)
      : "createdAt";
    const sortOrderParam = searchParams.get("sortOrder");
    const defaultOrder: Prisma.SortOrder = sortBy === "createdAt" ? "desc" : "asc";
    const sortOrder: Prisma.SortOrder =
      sortOrderParam === "asc" || sortOrderParam === "desc" ? sortOrderParam : defaultOrder;

    // An unrecognized gender can't match anything - return an empty page
    // instead of passing it into a Prisma enum filter (which throws).
    if (gender.invalid) {
      return NextResponse.json(paginated([], 0, pagination));
    }

    const where: Prisma.EmployeeWhereInput = {};
    if (search) {
      where.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { epfNo: { contains: search, mode: "insensitive" } },
        { serviceNo: { contains: search, mode: "insensitive" } },
        { nic: { contains: search, mode: "insensitive" } },
        { mobileNumber: { contains: search } },
      ];
    }
    if (branchId) where.branchId = branchId;
    if (gender.value) where.gender = gender.value;
    if (employeeType) where.employeeType = { equals: employeeType, mode: "insensitive" };

    const [items, total] = await prisma.$transaction([
      prisma.employee.findMany({
        where,
        select: employeeSelect,
        orderBy: [{ [sortBy]: sortOrder }, { id: "asc" }],
        skip: pagination.skip,
        take: pagination.take,
      }),
      prisma.employee.count({ where }),
    ]);

    return NextResponse.json(paginated(items, total, pagination));
  } catch (err) {
    return apiErrorResponse(err);
  }
}

/** Add an employee - every employee belongs to exactly one branch. */
export async function POST(req: NextRequest) {
  try {
    await requirePermission(PERMISSIONS.EMPLOYEES_CREATE);
    const body = await req.json().catch(() => ({}));
    const data = parseBody(employeeCreateSchema, body);

    await assertBranchExists(data.branchId);
    await assertEmployeeIdentifiersUnique(data);
    const employeeType = await resolveEmployeeType(data.employeeType);

    const employee = await prisma.employee.create({ data: { ...data, employeeType }, select: employeeSelect });
    return NextResponse.json({ employee }, { status: 201 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
