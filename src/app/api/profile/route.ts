import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession, apiErrorResponse, parseBody, ApiError } from "@/lib/api-auth";
import { profileUpdateSchema } from "@/lib/validators";
import { getProfile } from "@/lib/profile";
import { publicUserSelect } from "@/lib/users";

export async function GET() {
  try {
    const ctx = await requireSession();
    const profile = await getProfile(ctx);
    if (!profile) throw new ApiError(404, "User not found");
    return NextResponse.json(profile);
  } catch (err) {
    return apiErrorResponse(err);
  }
}

/** Users can change their own name and mobile number - never their email, role or active status. */
export async function PATCH(req: NextRequest) {
  try {
    const ctx = await requireSession();
    const body = await req.json().catch(() => ({}));
    const data = parseBody(profileUpdateSchema, body);

    const user = await prisma.user.update({
      where: { id: ctx.user.id },
      data,
      select: publicUserSelect,
    });

    return NextResponse.json({ user });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
