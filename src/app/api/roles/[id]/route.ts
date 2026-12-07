import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePermission, apiErrorResponse, parseBody, ApiError } from "@/lib/api-auth";
import { PERMISSIONS } from "@/lib/permissions";
import { roleUpdateSchema } from "@/lib/validators";
import { roleSummarySelect, formatRole, getRoleOrThrow, permissionMatrix } from "@/lib/roles";

/** A role plus the full permission catalog grouped by module, each flagged `granted` - enough to render a permission matrix. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePermission(PERMISSIONS.ROLES_VIEW);
    const { id } = await params;
    const role = formatRole(await getRoleOrThrow(id));
    return NextResponse.json({ role, permissionMatrix: permissionMatrix(role.permissions) });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

/** Rename a role / change its description. The code is immutable; permissions change via /api/roles/:id/permissions. */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requirePermission(PERMISSIONS.ROLES_UPDATE);
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const data = parseBody(roleUpdateSchema, body);

    const existing = await getRoleOrThrow(id);
    if (existing.isSuperAdmin && !ctx.isSuperAdmin) {
      throw new ApiError(403, "Only a super admin can edit the super admin role");
    }

    const role = await prisma.role.update({ where: { id }, data, select: roleSummarySelect });
    return NextResponse.json({ role: formatRole(role) });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

/** Delete a custom role. Seeded (system) roles and roles still held by users can't be deleted. */
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePermission(PERMISSIONS.ROLES_DELETE);
    const { id } = await params;

    const role = await getRoleOrThrow(id);
    if (role.isSystem || role.isSuperAdmin) {
      throw new ApiError(403, "System roles cannot be deleted");
    }
    if (role._count.users > 0) {
      throw new ApiError(409, "Cannot delete a role that is assigned to users - move them to another role first");
    }

    await prisma.role.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
