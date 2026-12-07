import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePermission, apiErrorResponse, parseBody, ApiError } from "@/lib/api-auth";
import { hashPassword } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/permissions";
import { userCreateSchema, parseBooleanParam } from "@/lib/validators";
import { getPagination, getSearch, paginated } from "@/lib/pagination";
import { publicUserSelect, getAssignableRole } from "@/lib/users";
import type { Prisma } from "@prisma/client";

/** List system users - search (name/email/mobile), `roleId` and `isActive` filters, server-side pagination. */
export async function GET(req: NextRequest) {
  try {
    await requirePermission(PERMISSIONS.USERS_VIEW);

    const { searchParams } = new URL(req.url);
    const search = getSearch(searchParams);
    const roleId = searchParams.get("roleId")?.trim() || undefined;
    const isActive = parseBooleanParam(searchParams.get("isActive"));
    const pagination = getPagination(searchParams);

    const where: Prisma.UserWhereInput = {};
    if (search) {
      where.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { email: { contains: search, mode: "insensitive" } },
        { mobileNumber: { contains: search } },
      ];
    }
    if (roleId) where.roleId = roleId;
    if (isActive !== undefined) where.isActive = isActive;

    const [items, total] = await prisma.$transaction([
      prisma.user.findMany({
        where,
        select: publicUserSelect,
        orderBy: { createdAt: "desc" },
        skip: pagination.skip,
        take: pagination.take,
      }),
      prisma.user.count({ where }),
    ]);

    return NextResponse.json(paginated(items, total, pagination));
  } catch (err) {
    return apiErrorResponse(err);
  }
}

/** Create a system user with a role. The password is stored only as a bcrypt hash. */
export async function POST(req: NextRequest) {
  try {
    const ctx = await requirePermission(PERMISSIONS.USERS_CREATE);
    const body = await req.json().catch(() => ({}));
    const data = parseBody(userCreateSchema, body);

    await getAssignableRole(ctx, data.roleId);

    const existing = await prisma.user.findUnique({ where: { email: data.email } });
    if (existing) {
      throw new ApiError(409, "A user with this email already exists");
    }

    const passwordHash = await hashPassword(data.password);
    const user = await prisma.user.create({
      data: {
        name: data.name,
        email: data.email,
        mobileNumber: data.mobileNumber ?? null,
        passwordHash,
        roleId: data.roleId,
        isActive: data.isActive ?? true,
      },
      select: publicUserSelect,
    });

    return NextResponse.json({ user }, { status: 201 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
