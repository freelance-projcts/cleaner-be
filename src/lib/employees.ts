import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { ApiError } from "./api-auth";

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
