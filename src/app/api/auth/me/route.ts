import { NextResponse } from "next/server";
import { apiErrorResponse, getAuthContext } from "@/lib/api-auth";
import { getProfile } from "@/lib/profile";

/**
 * The signed-in user, their role and their effective permission keys - a
 * frontend uses `permissions` to decide which menus/pages/actions to show.
 * Returns `{ user: null }` (200) when not signed in, so it can be called
 * unconditionally on app start.
 */
export async function GET() {
  try {
    const ctx = await getAuthContext();
    if (!ctx) {
      return NextResponse.json({ user: null, permissions: [] });
    }
    const profile = await getProfile(ctx);
    return NextResponse.json(profile ?? { user: null, permissions: [] });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
