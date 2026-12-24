import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { ApiError } from "./api-auth";
import { getConfigJson } from "./system-config";
import { EMPLOYEE_TYPES_CONFIG_KEY, normalizeEmployeeTypes, type EmployeeTypeDef } from "./employee-types";

export const employeeSelect = {
  id: true,
  epfNo: true,
  serviceNo: true,
  name: true,
  nic: true,
  appointDate: true,
  address: true,
  mobileNumber: true,
  gender: true,
  employeeType: true,
  branchId: true,
  createdAt: true,
  updatedAt: true,
  branch: { select: { id: true, name: true, city: true } },
} satisfies Prisma.EmployeeSelect;

export const employeeSortFields = ["name", "epfNo", "serviceNo", "appointDate", "createdAt"] as const;
export type EmployeeSortField = (typeof employeeSortFields)[number];

export async function assertBranchExists(branchId: string): Promise<void> {
  const branch = await prisma.branch.findUnique({ where: { id: branchId }, select: { id: true } });
  if (!branch) throw new ApiError(400, "Branch not found");
}

/**
 * EPF No, Service No and NIC are each unique per employee. Checked up front so
 * the 409 names the clashing field (the unique constraints still back this up
 * against concurrent writes).
 */
export async function assertEmployeeIdentifiersUnique(
  data: { epfNo?: string; serviceNo?: string; nic?: string },
  excludeId?: string
): Promise<void> {
  const fields = [
    { key: "epfNo", label: "EPF No", value: data.epfNo },
    { key: "serviceNo", label: "Service No", value: data.serviceNo },
    { key: "nic", label: "NIC", value: data.nic },
  ] as const;
  const checks = fields.filter((f) => f.value !== undefined);
  if (checks.length === 0) return;

  const clash = await prisma.employee.findFirst({
    where: {
      ...(excludeId ? { id: { not: excludeId } } : {}),
      OR: checks.map((f) => ({ [f.key]: f.value })),
    },
    select: { epfNo: true, serviceNo: true, nic: true },
  });
  if (!clash) return;

  const field = checks.find((f) => clash[f.key] === f.value);
  throw new ApiError(409, `An employee with this ${field?.label ?? "identifier"} already exists`);
}

/** The employee types from the EMPLOYEE_TYPES system config, in their configured order ([] if missing/invalid). */
export async function getEmployeeTypes(): Promise<EmployeeTypeDef[]> {
  return normalizeEmployeeTypes(await getConfigJson<unknown>(EMPLOYEE_TYPES_CONFIG_KEY, []));
}

/**
 * Resolve an employee type sent by a client to its code. Accepts the code
 * ("CLEANER") or, for convenience, the display name ("cleaner",
 * case-insensitive). null/undefined pass through unchanged (clear / leave).
 */
export async function resolveEmployeeType<T extends string | null | undefined>(type: T): Promise<string | T> {
  if (type === null || type === undefined) return type;
  const types = await getEmployeeTypes();
  const match =
    types.find((t) => t.code === type.toUpperCase()) ?? types.find((t) => t.name.toLowerCase() === type.toLowerCase());
  if (!match) {
    throw new ApiError(
      400,
      types.length
        ? `employeeType must be one of: ${types.map((t) => t.code).join(", ")}`
        : `No employee types are configured - add them to the ${EMPLOYEE_TYPES_CONFIG_KEY} system config first`
    );
  }
  return match.code;
}

/**
 * Refuse an EMPLOYEE_TYPES change that drops a code employees still use -
 * their type would point at nothing. (Renaming a type keeps its code, so
 * that's always fine.) `nextValue` is the parsed new config value, or null
 * when the whole config is being deleted.
 */
export async function assertEmployeeTypeCodesKept(nextValue: unknown | null): Promise<void> {
  const kept = new Set(nextValue === null ? [] : normalizeEmployeeTypes(nextValue).map((t) => t.code));
  const inUse = await prisma.employee.groupBy({
    by: ["employeeType"],
    where: { employeeType: { not: null } },
    _count: { _all: true },
  });
  const dropped = inUse.filter((g) => g.employeeType && !kept.has(g.employeeType));
  if (dropped.length) {
    const list = dropped.map((g) => `${g.employeeType} (${g._count._all} employee(s))`).join(", ");
    throw new ApiError(
      409,
      `Employee type code(s) still in use: ${list}. Move those employees to another type first - ` +
        `to rename a type, change its name and keep its code.`
    );
  }
}
