import { NextResponse } from "next/server";
import type { ZodType } from "zod";
import { getSession } from "./auth";
import { prisma } from "./prisma";
import { ALL_PERMISSION_KEYS, isPermissionKey, PermissionKey } from "./permissions";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function prismaErrorCode(err: unknown): string | undefined {
  if (err && typeof err === "object" && "code" in err && typeof (err as { code: unknown }).code === "string") {
    return (err as { code: string }).code;
  }
  return undefined;
}

export function apiErrorResponse(err: unknown): NextResponse {
  if (err instanceof ApiError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  switch (prismaErrorCode(err)) {
    case "P2002":
      return NextResponse.json({ error: "A record with this value already exists" }, { status: 409 });
    case "P2003":
      return NextResponse.json({ error: "Referenced record does not exist" }, { status: 400 });
    case "P2025":
      return NextResponse.json({ error: "Record not found" }, { status: 404 });
  }
  console.error(err);
  return NextResponse.json({ error: "Internal server error" }, { status: 500 });
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  mobileNumber: string | null;
  role: {
    id: string;
    code: string;
    name: string;
    isSuperAdmin: boolean;
  };
}

export interface AuthContext {
  user: AuthUser;
  /** Effective permissions - every catalog key for a super admin role. */
  permissions: PermissionKey[];
  isSuperAdmin: boolean;
  can(key: PermissionKey): boolean;
}

/**
 * Resolve the signed-in user and their effective permissions from the
 * database (never from the token), so a role change, permission revoke,
 * deactivation or password reset takes effect on the very next request.
 * Returns null when there's no valid, current session.
 */
export async function getAuthContext(): Promise<AuthContext | null> {
  const session = await getSession();
  if (!session) return null;

  const user = await prisma.user.findUnique({
    where: { id: session.sub },
    select: {
      id: true,
      name: true,
      email: true,
      mobileNumber: true,
      isActive: true,
      sessionVersion: true,
      role: {
        select: {
          id: true,
          code: true,
          name: true,
          isSuperAdmin: true,
          permissions: { select: { permission: { select: { key: true } } } },
        },
      },
    },
  });
  if (!user || !user.isActive || user.sessionVersion !== session.sv) return null;

  const isSuperAdmin = user.role.isSuperAdmin;
  const permissions = isSuperAdmin
    ? [...ALL_PERMISSION_KEYS]
    : user.role.permissions.map((rp) => rp.permission.key).filter(isPermissionKey);
  const granted = new Set<string>(permissions);

  return {
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      mobileNumber: user.mobileNumber,
      role: {
        id: user.role.id,
        code: user.role.code,
        name: user.role.name,
        isSuperAdmin,
      },
    },
    permissions,
    isSuperAdmin,
    can: (key) => isSuperAdmin || granted.has(key),
  };
}

/** Require any authenticated, active user. Throws ApiError(401) otherwise. */
export async function requireSession(): Promise<AuthContext> {
  const ctx = await getAuthContext();
  if (!ctx) throw new ApiError(401, "Not authenticated");
  return ctx;
}

/**
 * Require an authenticated user whose role holds every one of the given
 * permissions. Throws ApiError(401) when not signed in, ApiError(403) when a
 * permission is missing. This is the only authorization check endpoints use -
 * access is never decided by role name.
 */
export async function requirePermission(...keys: PermissionKey[]): Promise<AuthContext> {
  const ctx = await requireSession();
  const missing = keys.filter((key) => !ctx.can(key));
  if (missing.length > 0) {
    throw new ApiError(403, `You do not have permission to perform this action (requires: ${missing.join(", ")})`);
  }
  return ctx;
}

/** Parse a request body against a Zod schema, throwing a 400 ApiError with a readable message on failure. */
export function parseBody<T>(schema: ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    const message = result.error.issues
      .map((i) => (i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message))
      .join("; ");
    throw new ApiError(400, message || "Invalid input");
  }
  return result.data;
}
