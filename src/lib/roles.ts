import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "./prisma";
import { ApiError, AuthContext } from "./api-auth";
import { ALL_PERMISSION_KEYS, isPermissionKey, PERMISSION_CATALOG, PermissionKey } from "./permissions";

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * Make sure every catalog permission exists as a row. Cheap and idempotent
 * (one INSERT ... ON CONFLICT DO NOTHING), so permission writes never fail
 * just because a newly added key hasn't been seeded yet.
 */
export async function syncPermissionCatalog(db: Db = prisma): Promise<void> {
  await db.permission.createMany({
    data: PERMISSION_CATALOG.map(({ key, module, name, description }) => ({ key, module, name, description })),
    skipDuplicates: true,
  });
}

/** Validate a list of permission keys against the catalog, de-duplicated. Unknown keys are a 400. */
export function validatePermissionKeys(keys: string[]): PermissionKey[] {
  const unknown = keys.filter((key) => !isPermissionKey(key));
  if (unknown.length > 0) {
    throw new ApiError(400, `Unknown permission(s): ${unknown.join(", ")}`);
  }
  return [...new Set(keys as PermissionKey[])];
}

/**
 * A user can only hand out permissions they hold themselves, so nobody can
 * escalate past their own access by editing a role. Super admins hold every
 * permission, so this never restricts them.
 */
export function assertCanGrant(ctx: AuthContext, keys: PermissionKey[]): void {
  const notHeld = keys.filter((key) => !ctx.can(key));
  if (notHeld.length > 0) {
    throw new ApiError(403, `You cannot grant permissions you do not hold: ${notHeld.join(", ")}`);
  }
}

/** Roles whose permissions can't be edited (super admin always holds everything). */
export function assertPermissionsEditable(role: { isSuperAdmin: boolean }): void {
  if (role.isSuperAdmin) {
    throw new ApiError(400, "The super admin role always has every permission and cannot be changed");
  }
}

export async function getPermissionIds(db: Db, keys: PermissionKey[]): Promise<string[]> {
  if (keys.length === 0) return [];
  await syncPermissionCatalog(db);
  const rows = await db.permission.findMany({ where: { key: { in: keys } }, select: { id: true } });
  return rows.map((r) => r.id);
}

export const roleSummarySelect = {
  id: true,
  code: true,
  name: true,
  description: true,
  isSuperAdmin: true,
  isSystem: true,
  createdAt: true,
  updatedAt: true,
  permissions: { select: { permission: { select: { key: true } } } },
  _count: { select: { users: true } },
} satisfies Prisma.RoleSelect;

type RoleSummaryRow = Prisma.RoleGetPayload<{ select: typeof roleSummarySelect }>;

/** Flatten a role row for the API: permission keys as a plain list (every key for super admin roles). */
export function formatRole(role: RoleSummaryRow) {
  const { permissions, _count, ...rest } = role;
  return {
    ...rest,
    userCount: _count.users,
    permissions: role.isSuperAdmin
      ? [...ALL_PERMISSION_KEYS]
      : permissions.map((rp) => rp.permission.key).filter(isPermissionKey).sort(),
  };
}

export async function getRoleOrThrow(id: string) {
  const role = await prisma.role.findUnique({ where: { id }, select: roleSummarySelect });
  if (!role) throw new ApiError(404, "Role not found");
  return role;
}

/** The whole catalog grouped by module, each permission flagged with whether `granted` contains it - drives a permission-matrix UI. */
export function permissionMatrix(granted: Iterable<string>) {
  const grantedSet = new Set(granted);
  const modules = new Map<string, { key: string; name: string; description: string; granted: boolean }[]>();
  for (const p of PERMISSION_CATALOG) {
    const list = modules.get(p.module) ?? [];
    list.push({ key: p.key, name: p.name, description: p.description, granted: grantedSet.has(p.key) });
    modules.set(p.module, list);
  }
  return [...modules.entries()].map(([module, permissions]) => ({ module, permissions }));
}
