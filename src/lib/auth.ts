import { SignJWT, jwtVerify } from "jose";
import bcrypt from "bcryptjs";
import { cookies, headers } from "next/headers";

const SESSION_COOKIE = "cleaner_session";
const JWT_SECRET = process.env.JWT_SECRET ?? "dev-secret-change-me";
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN ?? "4h";

const UNIT_SECONDS: Record<string, number> = { s: 1, m: 60, h: 60 * 60, d: 60 * 60 * 24 };

/** Convert a jose-style duration ("30m", "4h", "7d") to seconds. A bare number is treated as hours. */
export function durationToSeconds(value: string): number {
  const match = /^\s*(\d+)\s*([smhd])?\s*$/i.exec(value);
  if (!match) return 4 * 60 * 60;
  const amount = Number.parseInt(match[1], 10);
  const unit = (match[2] ?? "h").toLowerCase();
  return amount * UNIT_SECONDS[unit];
}

/** Session/cookie lifetime in seconds - derived from JWT_EXPIRES_IN so the two never drift. */
export const SESSION_MAX_AGE_SECONDS = durationToSeconds(JWT_EXPIRES_IN);

function secretKey() {
  return new TextEncoder().encode(JWT_SECRET);
}

export interface SessionPayload {
  sub: string; // user id
  role: string; // role code, informational only - authorization always re-reads the role from the database
  name: string;
  email: string;
  sv: number; // User.sessionVersion at sign-in
}

const BCRYPT_ROUNDS = 10;

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export async function signSession(payload: SessionPayload): Promise<string> {
  return new SignJWT({ role: payload.role, name: payload.name, email: payload.email, sv: payload.sv })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE_SECONDS}s`)
    .sign(secretKey());
}

export async function verifySession(token: string): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey());
    if (typeof payload.sub !== "string") return null;
    return {
      sub: payload.sub,
      role: payload.role as string,
      name: payload.name as string,
      email: payload.email as string,
      sv: typeof payload.sv === "number" ? payload.sv : 0,
    };
  } catch {
    return null;
  }
}

export const SESSION_COOKIE_NAME = SESSION_COOKIE;

/**
 * Read + verify the session token from the Next.js `cookies()` API (Route
 * Handlers). Falls back to an `Authorization: Bearer <token>` header so
 * non-browser clients (Postman, mobile, curl) can authenticate with the token
 * returned from /api/auth/login instead of a cookie.
 *
 * This only proves the token is genuine - use requireSession()/requirePermission()
 * from api-auth.ts, which also check the user is still active and the token
 * hasn't been revoked.
 */
export async function getSession(): Promise<SessionPayload | null> {
  const store = await cookies();
  let token = store.get(SESSION_COOKIE)?.value;
  if (!token) {
    const hdrs = await headers();
    const authHeader = hdrs.get("authorization");
    if (authHeader?.startsWith("Bearer ")) {
      token = authHeader.slice("Bearer ".length);
    }
  }
  if (!token) return null;
  return verifySession(token);
}

export function sessionCookieOptions(maxAgeSeconds: number) {
  return {
    name: SESSION_COOKIE,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: maxAgeSeconds,
  };
}
