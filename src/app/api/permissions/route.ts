import { NextResponse } from "next/server";
import { requirePermission, apiErrorResponse } from "@/lib/api-auth";
import { PERMISSIONS, PERMISSION_CATALOG } from "@/lib/permissions";
import { permissionMatrix } from "@/lib/roles";

/** The full permission catalog - every key that can be granted to a role - as a flat list and grouped by module. */
export async function GET() {
  try {
    await requirePermission(PERMISSIONS.ROLES_VIEW);
    const modules = permissionMatrix([]).map(({ module, permissions }) => ({
      module,
      permissions: permissions.map(({ key, name, description }) => ({ key, name, description })),
    }));
    return NextResponse.json({ permissions: PERMISSION_CATALOG, modules });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
