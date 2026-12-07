import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePermission, apiErrorResponse, parseBody } from "@/lib/api-auth";
import { PERMISSIONS } from "@/lib/permissions";
import { branchCreateSchema, parseBooleanParam } from "@/lib/validators";
import { getPagination, getSearch, paginated } from "@/lib/pagination";
import { branchSelect, formatBranch } from "@/lib/branches";
import type { Prisma } from "@prisma/client";

/**
 * List branches with their employee counts - search (name/city/address),
 * `city` filter, server-side pagination. `?all=true` returns every branch in
 * one page (for dropdowns such as the employee form's branch picker).
 */
export async function GET(req: NextRequest) {
  try {
    await requirePermission(PERMISSIONS.BRANCHES_VIEW);

    const { searchParams } = new URL(req.url);
    const search = getSearch(searchParams);
    const city = searchParams.get("city")?.trim() || undefined;
    const all = parseBooleanParam(searchParams.get("all")) === true;

    const where: Prisma.BranchWhereInput = {};
    if (search) {
      where.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { city: { contains: search, mode: "insensitive" } },
        { address: { contains: search, mode: "insensitive" } },
      ];
    }
    if (city) where.city = { equals: city, mode: "insensitive" };

    if (all) {
      const items = await prisma.branch.findMany({ where, select: branchSelect, orderBy: { name: "asc" } });
      const total = items.length;
      return NextResponse.json({ items: items.map(formatBranch), total, page: 1, pageSize: total, totalPages: total ? 1 : 0 });
    }

    const pagination = getPagination(searchParams);
    const [items, total] = await prisma.$transaction([
      prisma.branch.findMany({
        where,
        select: branchSelect,
        orderBy: { name: "asc" },
        skip: pagination.skip,
        take: pagination.take,
      }),
      prisma.branch.count({ where }),
    ]);

    return NextResponse.json(paginated(items.map(formatBranch), total, pagination));
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    await requirePermission(PERMISSIONS.BRANCHES_CREATE);
    const body = await req.json().catch(() => ({}));
    const data = parseBody(branchCreateSchema, body);

    const branch = await prisma.branch.create({ data, select: branchSelect });
    return NextResponse.json({ branch: formatBranch(branch) }, { status: 201 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
