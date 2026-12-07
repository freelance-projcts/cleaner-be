import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePermission, apiErrorResponse, parseBody, ApiError } from "@/lib/api-auth";
import { PERMISSIONS } from "@/lib/permissions";
import { roleCreateSchema } from "@/lib/validators";
import { getSearch } from "@/lib/pagination";
import {
  roleSummarySelect,
  formatRole,
  validatePermissionKeys,
  assertCanGrant,
  getPermissionIds,
} from "@/lib/roles";
import type { Prisma } from "@prisma/client";

/** List every role with its permission keys and how many users hold it. Roles are few, so this isn't paginated. */
export async function GET(req: NextRequest) {
  try {
    await requirePermission(PERMISSIONS.ROLES_VIEW);
    const { searchParams } = new URL(req.url);
    const search = getSearch(searchParams);

    const where: Prisma.RoleWhereInput = {};
    if (search) {
      where.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { code: { contains: search, mode: "insensitive" } },
      ];
    }

    const roles = await prisma.role.findMany({
      where,
      select: roleSummarySelect,
      orderBy: [{ isSuperAdmin: "desc" }, { isSystem: "desc" }, { name: "asc" }],
    });
    return NextResponse.json({ roles: roles.map(formatRole) });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

/**
 * Create a role, optionally with an initial permission set. Granting
 * permissions at creation also needs roles.assign_permissions. A super admin
 * role can't be created through the API.
 */
export async function POST(req: NextRequest) {
  try {
    const ctx = await requirePermission(PERMISSIONS.ROLES_CREATE);
    const body = await req.json().catch(() => ({}));
    const data = parseBody(roleCreateSchema, body);

    const keys = validatePermissionKeys(data.permissionKeys ?? []);
    if (keys.length > 0) {
      if (!ctx.can(PERMISSIONS.ROLES_ASSIGN_PERMISSIONS)) {
        throw new ApiError(403, `You do not have permission to perform this action (requires: ${PERMISSIONS.ROLES_ASSIGN_PERMISSIONS})`);
      }
      assertCanGrant(ctx, keys);
    }

    const role = await prisma.$transaction(async (tx) => {
      const permissionIds = await getPermissionIds(tx, keys);
      return tx.role.create({
        data: {
          code: data.code,
          name: data.name,
          description: data.description ?? null,
          permissions: { create: permissionIds.map((permissionId) => ({ permissionId })) },
        },
        select: roleSummarySelect,
      });
    });

    return NextResponse.json({ role: formatRole(role) }, { status: 201 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
