import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { ApiError, AuthContext } from "./api-auth";

/** Every user field that's safe to return from the API - never includes passwordHash or sessionVersion. */
export const publicUserSelect = {
  id: true,
  name: true,
  email: true,
  mobileNumber: true,
  isActive: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
  role: { select: { id: true, code: true, name: true, isSuperAdmin: true } },
} satisfies Prisma.UserSelect;

export type PublicUser = Prisma.UserGetPayload<{ select: typeof publicUserSelect }>;

/** Only a super admin may create, edit, deactivate or delete a user who holds a super admin role. */
export function assertCanManageUser(ctx: AuthContext, target: { role: { isSuperAdmin: boolean } }): void {
  if (target.role.isSuperAdmin && !ctx.isSuperAdmin) {
    throw new ApiError(403, "Only a super admin can manage super admin users");
  }
}

/** Load a role for assignment to a user, refusing super admin roles to anyone who isn't a super admin. */
export async function getAssignableRole(ctx: AuthContext, roleId: string) {
  const role = await prisma.role.findUnique({ where: { id: roleId } });
  if (!role) throw new ApiError(400, "Role not found");
  if (role.isSuperAdmin && !ctx.isSuperAdmin) {
    throw new ApiError(403, "Only a super admin can assign the super admin role");
  }
  return role;
}

/**
 * Refuse to remove the last active super admin (by deactivating, deleting or
 * changing their role) - otherwise nobody could manage roles any more.
 */
export async function assertNotLastActiveSuperAdmin(userId: string): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { isActive: true, role: { select: { isSuperAdmin: true } } },
  });
  if (!user || !user.isActive || !user.role.isSuperAdmin) return;

  const otherActiveSuperAdmins = await prisma.user.count({
    where: { id: { not: userId }, isActive: true, role: { isSuperAdmin: true } },
  });
  if (otherActiveSuperAdmins === 0) {
    throw new ApiError(409, "Cannot remove the last active super admin");
  }
}
