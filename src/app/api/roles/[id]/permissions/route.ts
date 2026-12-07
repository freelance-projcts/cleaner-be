import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePermission, apiErrorResponse, parseBody } from "@/lib/api-auth";
import { PERMISSIONS } from "@/lib/permissions";
import { rolePermissionsSetSchema, rolePermissionsChangeSchema } from "@/lib/validators";
import {
  roleSummarySelect,
  formatRole,
  getRoleOrThrow,
  permissionMatrix,
  validatePermissionKeys,
  assertCanGrant,
  assertPermissionsEditable,
  getPermissionIds,
} from "@/lib/roles";

/*
 * A role's permissions control both what a frontend shows (the *.view keys)
 * and which endpoints its users can call. Changes apply on the users' very
 * next request - permissions are read from the database, not the session token.
 */

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePermission(PERMISSIONS.ROLES_VIEW);
    const { id } = await params;
    const role = formatRole(await getRoleOrThrow(id));
    return NextResponse.json({
      roleId: role.id,
      permissions: role.permissions,
      permissionMatrix: permissionMatrix(role.permissions),
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

/** Replace the role's whole permission set with `permissionKeys`. */
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requirePermission(PERMISSIONS.ROLES_ASSIGN_PERMISSIONS);
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const data = parseBody(rolePermissionsSetSchema, body);

    const existing = formatRole(await getRoleOrThrow(id));
    assertPermissionsEditable(existing);

    const keys = validatePermissionKeys(data.permissionKeys);
    const current = new Set<string>(existing.permissions);
    assertCanGrant(ctx, keys.filter((key) => !current.has(key)));

    const role = await prisma.$transaction(async (tx) => {
      const permissionIds = await getPermissionIds(tx, keys);
      await tx.rolePermission.deleteMany({ where: { roleId: id } });
      await tx.rolePermission.createMany({
        data: permissionIds.map((permissionId) => ({ roleId: id, permissionId })),
      });
      return tx.role.findUniqueOrThrow({ where: { id }, select: roleSummarySelect });
    });

    return NextResponse.json({ role: formatRole(role) });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

/** Grant and/or revoke individual permissions: `{ "grant": [...], "revoke": [...] }`. */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requirePermission(PERMISSIONS.ROLES_ASSIGN_PERMISSIONS);
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const data = parseBody(rolePermissionsChangeSchema, body);

    const existing = await getRoleOrThrow(id);
    assertPermissionsEditable(existing);

    const grant = validatePermissionKeys(data.grant);
    const revoke = validatePermissionKeys(data.revoke);
    assertCanGrant(ctx, grant);

    const role = await prisma.$transaction(async (tx) => {
      const grantIds = await getPermissionIds(tx, grant);
      if (grantIds.length > 0) {
        await tx.rolePermission.createMany({
          data: grantIds.map((permissionId) => ({ roleId: id, permissionId })),
          skipDuplicates: true,
        });
      }
      if (revoke.length > 0) {
        await tx.rolePermission.deleteMany({
          where: { roleId: id, permission: { key: { in: revoke } } },
        });
      }
      return tx.role.findUniqueOrThrow({ where: { id }, select: roleSummarySelect });
    });

    return NextResponse.json({ role: formatRole(role) });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
