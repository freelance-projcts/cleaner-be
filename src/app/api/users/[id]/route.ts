import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePermission, apiErrorResponse, parseBody, ApiError } from "@/lib/api-auth";
import { PERMISSIONS } from "@/lib/permissions";
import { userUpdateSchema } from "@/lib/validators";
import {
  publicUserSelect,
  assertCanManageUser,
  getAssignableRole,
  assertNotLastActiveSuperAdmin,
} from "@/lib/users";
import type { Prisma } from "@prisma/client";

async function getUserOrThrow(id: string) {
  const user = await prisma.user.findUnique({ where: { id }, select: publicUserSelect });
  if (!user) throw new ApiError(404, "User not found");
  return user;
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePermission(PERMISSIONS.USERS_VIEW);
    const { id } = await params;
    const user = await getUserOrThrow(id);
    return NextResponse.json({ user });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

/**
 * Edit a user's details, change their role, or activate/deactivate them.
 * Users can't change their own role or deactivate themselves here (use
 * /api/profile for self-service edits), and only super admins can touch
 * super admin users or hand out the super admin role.
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requirePermission(PERMISSIONS.USERS_UPDATE);
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const data = parseBody(userUpdateSchema, body);

    const target = await getUserOrThrow(id);
    assertCanManageUser(ctx, target);

    const isSelf = target.id === ctx.user.id;
    const roleChanging = data.roleId !== undefined && data.roleId !== target.role.id;
    const deactivating = data.isActive === false && target.isActive;

    if (isSelf && roleChanging) throw new ApiError(403, "You cannot change your own role");
    if (isSelf && deactivating) throw new ApiError(403, "You cannot deactivate your own account");

    if (roleChanging) {
      const newRole = await getAssignableRole(ctx, data.roleId!);
      if (!newRole.isSuperAdmin) await assertNotLastActiveSuperAdmin(target.id);
    }
    if (deactivating) await assertNotLastActiveSuperAdmin(target.id);

    if (data.email && data.email !== target.email) {
      const existing = await prisma.user.findUnique({ where: { email: data.email } });
      if (existing) throw new ApiError(409, "A user with this email already exists");
    }

    const update: Prisma.UserUncheckedUpdateInput = { ...data };
    // Deactivation revokes the user's existing sessions immediately.
    if (deactivating) update.sessionVersion = { increment: 1 };

    const user = await prisma.user.update({ where: { id }, data: update, select: publicUserSelect });
    return NextResponse.json({ user });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requirePermission(PERMISSIONS.USERS_DELETE);
    const { id } = await params;

    const target = await getUserOrThrow(id);
    if (target.id === ctx.user.id) throw new ApiError(403, "You cannot delete your own account");
    assertCanManageUser(ctx, target);
    await assertNotLastActiveSuperAdmin(target.id);

    await prisma.user.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
