import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePermission, apiErrorResponse, parseBody, ApiError } from "@/lib/api-auth";
import { PERMISSIONS } from "@/lib/permissions";
import { systemConfigUpdateSchema, validateConfigValue } from "@/lib/validators";
import { formatSystemConfig } from "@/lib/system-config";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePermission(PERMISSIONS.SYSTEM_CONFIGS_VIEW);
    const { id } = await params;
    const config = await prisma.systemConfig.findUnique({ where: { id } });
    if (!config) throw new ApiError(404, "System config not found");
    return NextResponse.json({ config: formatSystemConfig(config) });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

/** Change a variable's display name, value, type or description. The key can't change - code refers to it. */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePermission(PERMISSIONS.SYSTEM_CONFIGS_UPDATE);
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    if (body && typeof body === "object" && "key" in body) {
      throw new ApiError(400, "key cannot be changed - delete the config and create a new one instead");
    }
    const data = parseBody(systemConfigUpdateSchema, body);

    const existing = await prisma.systemConfig.findUnique({ where: { id } });
    if (!existing) throw new ApiError(404, "System config not found");

    // Validate the value against the type it will have after this update.
    const valueType = data.valueType ?? existing.valueType;
    const value = data.value ?? existing.value;
    const error = validateConfigValue(valueType, value);
    if (error) throw new ApiError(400, `value: ${error}`);

    const config = await prisma.systemConfig.update({ where: { id }, data });
    return NextResponse.json({ config: formatSystemConfig(config) });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePermission(PERMISSIONS.SYSTEM_CONFIGS_DELETE);
    const { id } = await params;
    await prisma.systemConfig.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
