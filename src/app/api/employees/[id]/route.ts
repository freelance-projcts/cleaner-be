import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePermission, apiErrorResponse, parseBody, ApiError } from "@/lib/api-auth";
import { PERMISSIONS } from "@/lib/permissions";
import { employeeUpdateSchema } from "@/lib/validators";
import { employeeSelect, assertBranchExists, assertEmployeeIdentifiersUnique } from "@/lib/employees";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePermission(PERMISSIONS.EMPLOYEES_VIEW);
    const { id } = await params;
    const employee = await prisma.employee.findUnique({ where: { id }, select: employeeSelect });
    if (!employee) throw new ApiError(404, "Employee not found");
    return NextResponse.json({ employee });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

/** Edit an employee. Sending `branchId` moves (re-assigns) the employee to that branch. */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePermission(PERMISSIONS.EMPLOYEES_UPDATE);
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const data = parseBody(employeeUpdateSchema, body);

    const existing = await prisma.employee.findUnique({ where: { id }, select: { id: true } });
    if (!existing) throw new ApiError(404, "Employee not found");

    if (data.branchId) await assertBranchExists(data.branchId);
    await assertEmployeeIdentifiersUnique(data, id);

    const employee = await prisma.employee.update({ where: { id }, data, select: employeeSelect });
    return NextResponse.json({ employee });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePermission(PERMISSIONS.EMPLOYEES_DELETE);
    const { id } = await params;
    await prisma.employee.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
