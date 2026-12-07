import { prisma } from "./prisma";
import type { AuthContext } from "./api-auth";
import { publicUserSelect } from "./users";

/** Shared by GET /api/profile and GET /api/auth/me - the current user plus their effective permissions. */
export async function getProfile(ctx: AuthContext) {
  const user = await prisma.user.findUnique({ where: { id: ctx.user.id }, select: publicUserSelect });
  if (!user) return null;
  return { user, permissions: ctx.permissions };
}
