import type { Prisma } from "@prisma/client";

export const branchSelect = {
  id: true,
  name: true,
  address: true,
  city: true,
  contactNumber: true,
  email: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { employees: true } },
} satisfies Prisma.BranchSelect;

type BranchRow = Prisma.BranchGetPayload<{ select: typeof branchSelect }>;

export function formatBranch(branch: BranchRow) {
  const { _count, ...rest } = branch;
  return { ...rest, employeeCount: _count.employees };
}
