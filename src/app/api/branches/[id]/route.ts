import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePermission, apiErrorResponse, parseBody, ApiError } from "@/lib/api-auth";
import { PERMISSIONS } from "@/lib/permissions";
import { branchUpdateSchema } from "@/lib/validators";
import { branchSelect, formatBranch } from "@/lib/branches";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePermission(PERMISSIONS.BRANCHES_VIEW);
    const { id } = await params;
    const branch = await prisma.branch.findUnique({ where: { id }, select: branchSelect });
    if (!branch) throw new ApiError(404, "Branch not found");
    return NextResponse.json({ branch: formatBranch(branch) });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePermission(PERMISSIONS.BRANCHES_UPDATE);
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const data = parseBody(branchUpdateSchema, body);

    const branch = await prisma.branch.update({ where: { id }, data, select: branchSelect });
    return NextResponse.json({ branch: formatBranch(branch) });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

/** Remove a branch. Refused while employees are still assigned to it - move them to another branch first. */
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePermission(PERMISSIONS.BRANCHES_DELETE);
    const { id } = await params;

    const employeeCount = await prisma.employee.count({ where: { branchId: id } });
    if (employeeCount > 0) {
      throw new ApiError(
        409,
        `Cannot delete a branch that has ${employeeCount} employee(s) assigned - move them to another branch first`
      );
    }

    await prisma.branch.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
