import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession, apiErrorResponse, parseBody, ApiError } from "@/lib/api-auth";
import { changePasswordSchema } from "@/lib/validators";
import { hashPassword, verifyPassword, signSession, sessionCookieOptions, SESSION_MAX_AGE_SECONDS } from "@/lib/auth";

/**
 * Changing the password signs the user out everywhere else (sessionVersion
 * bump) and returns a fresh token + cookie for the current client.
 */
export async function POST(req: NextRequest) {
  try {
    const ctx = await requireSession();
    const body = await req.json().catch(() => ({}));
    const data = parseBody(changePasswordSchema, body);

    const user = await prisma.user.findUnique({ where: { id: ctx.user.id } });
    if (!user) throw new ApiError(404, "User not found");

    const valid = await verifyPassword(data.currentPassword, user.passwordHash);
    if (!valid) throw new ApiError(400, "Current password is incorrect");

    const passwordHash = await hashPassword(data.newPassword);
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash, sessionVersion: { increment: 1 } },
      select: { id: true, name: true, email: true, sessionVersion: true },
    });

    const token = await signSession({
      sub: updated.id,
      role: ctx.user.role.code,
      name: updated.name,
      email: updated.email,
      sv: updated.sessionVersion,
    });

    const res = NextResponse.json({ ok: true, token });
    res.cookies.set({ ...sessionCookieOptions(SESSION_MAX_AGE_SECONDS), value: token });
    return res;
  } catch (err) {
    return apiErrorResponse(err);
  }
}
