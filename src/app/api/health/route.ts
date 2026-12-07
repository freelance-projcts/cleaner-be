import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

/** Liveness/readiness probe for Docker, load balancers and uptime checks - also confirms the database is reachable. */
export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({ status: "ok", database: "ok" });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ status: "error", database: "unreachable" }, { status: 503 });
  }
}
