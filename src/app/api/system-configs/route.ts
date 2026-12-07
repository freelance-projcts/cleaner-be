import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePermission, apiErrorResponse, parseBody, ApiError } from "@/lib/api-auth";
import { PERMISSIONS } from "@/lib/permissions";
import { systemConfigCreateSchema, configValueTypes, normalizeEnumParam } from "@/lib/validators";
import { getPagination, getSearch, paginated } from "@/lib/pagination";
import { formatSystemConfig } from "@/lib/system-config";
import type { Prisma } from "@prisma/client";

/** List system config variables - search (key/display name), `valueType` filter, `key` exact match, server-side pagination. */
export async function GET(req: NextRequest) {
  try {
    await requirePermission(PERMISSIONS.SYSTEM_CONFIGS_VIEW);

    const { searchParams } = new URL(req.url);
    const search = getSearch(searchParams);
    const key = searchParams.get("key")?.trim().toUpperCase() || undefined;
    const valueType = normalizeEnumParam(searchParams.get("valueType"), configValueTypes);
    const pagination = getPagination(searchParams);

    if (valueType.invalid) {
      return NextResponse.json(paginated([], 0, pagination));
    }

    const where: Prisma.SystemConfigWhereInput = {};
    if (search) {
      where.OR = [
        { key: { contains: search, mode: "insensitive" } },
        { displayName: { contains: search, mode: "insensitive" } },
      ];
    }
    if (key) where.key = key;
    if (valueType.value) where.valueType = valueType.value;

    const [items, total] = await prisma.$transaction([
      prisma.systemConfig.findMany({
        where,
        orderBy: { key: "asc" },
        skip: pagination.skip,
        take: pagination.take,
      }),
      prisma.systemConfig.count({ where }),
    ]);

    return NextResponse.json(paginated(items.map(formatSystemConfig), total, pagination));
  } catch (err) {
    return apiErrorResponse(err);
  }
}

/** Add a system-defined variable: a unique UPPER_SNAKE key, a display name, a value and the value's type. */
export async function POST(req: NextRequest) {
  try {
    await requirePermission(PERMISSIONS.SYSTEM_CONFIGS_CREATE);
    const body = await req.json().catch(() => ({}));
    const data = parseBody(systemConfigCreateSchema, body);

    const existing = await prisma.systemConfig.findUnique({ where: { key: data.key } });
    if (existing) throw new ApiError(409, `A system config with key ${data.key} already exists`);

    const config = await prisma.systemConfig.create({ data });
    return NextResponse.json({ config: formatSystemConfig(config) }, { status: 201 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
