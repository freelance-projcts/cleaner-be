import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyPassword, signSession, sessionCookieOptions, SESSION_MAX_AGE_SECONDS } from "@/lib/auth";
import { loginSchema } from "@/lib/validators";
import { apiErrorResponse, ApiError, parseBody } from "@/lib/api-auth";
import { ALL_PERMISSION_KEYS, isPermissionKey } from "@/lib/permissions";
import { publicUserSelect } from "@/lib/users";

/**
 * There is no public sign-up: every account is created by a user holding the
 * users.create permission (POST /api/users). The very first super admin comes
 * from the seed script.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const data = parseBody(loginSchema, body);

    const user = await prisma.user.findUnique({
      where: { email: data.email },
      select: {
        id: true,
        passwordHash: true,
        isActive: true,
        sessionVersion: true,
        role: { select: { isSuperAdmin: true, permissions: { select: { permission: { select: { key: true } } } } } },
      },
    });
    if (!user) {
      throw new ApiError(401, "Invalid email or password");
    }
    const valid = await verifyPassword(data.password, user.passwordHash);
    if (!valid) {
      throw new ApiError(401, "Invalid email or password");
    }
    // Checked only after the password, so this doesn't reveal which emails exist.
    if (!user.isActive) {
      throw new ApiError(403, "This account has been deactivated");
    }

    const updated = await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
      select: publicUserSelect,
    });

    const token = await signSession({
      sub: updated.id,
      role: updated.role.code,
      name: updated.name,
      email: updated.email,
      sv: user.sessionVersion,
    });

    const permissions = user.role.isSuperAdmin
      ? [...ALL_PERMISSION_KEYS]
      : user.role.permissions.map((rp) => rp.permission.key).filter(isPermissionKey);

    const res = NextResponse.json({ user: updated, permissions, token });
    res.cookies.set({ ...sessionCookieOptions(SESSION_MAX_AGE_SECONDS), value: token });
    return res;
  } catch (err) {
    return apiErrorResponse(err);
  }
}
