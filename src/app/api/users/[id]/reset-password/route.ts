import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePermission, apiErrorResponse, parseBody, ApiError } from "@/lib/api-auth";
import { hashPassword } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/permissions";
import { userResetPasswordSchema } from "@/lib/validators";
import { assertCanManageUser } from "@/lib/users";

/**
 * Set a new password for another user (e.g. they forgot theirs). Signs that
 * user out of every existing session. Users change their own password via
 * POST /api/profile/change-password, which also checks the current one.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requirePermission(PERMISSIONS.USERS_UPDATE);
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const data = parseBody(userResetPasswordSchema, body);

    const target = await prisma.user.findUnique({
      where: { id },
      select: { id: true, role: { select: { isSuperAdmin: true } } },
    });
    if (!target) throw new ApiError(404, "User not found");
    if (target.id === ctx.user.id) {
      throw new ApiError(400, "Use /api/profile/change-password to change your own password");
    }
    assertCanManageUser(ctx, target);

    const passwordHash = await hashPassword(data.newPassword);
    await prisma.user.update({
      where: { id },
      data: { passwordHash, sessionVersion: { increment: 1 } },
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
