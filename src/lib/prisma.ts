import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

declare global {
  var __prisma: PrismaClient | undefined;
}

// Connect through node-postgres (driver adapter) instead of Prisma's built-in
// Rust connector. Node's socket layer does "happy eyeballs" (falls back from
// IPv6 to IPv4), so hosts like Neon that publish AAAA records still connect on
// networks where IPv6 is broken - the Rust connector times out there (P1001).
function createPrismaClient() {
  const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
  return new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });
}

export const prisma = global.__prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  global.__prisma = prisma;
}
