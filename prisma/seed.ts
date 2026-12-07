import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { PERMISSION_CATALOG, DEFAULT_ROLE_PERMISSIONS, SYSTEM_ROLE_CODES, PermissionKey } from "../src/lib/permissions";

const prisma = new PrismaClient();

/**
 * Idempotent - safe to re-run after every deploy:
 *  - syncs the permission catalog (src/lib/permissions.ts) into the database,
 *  - creates the Super Admin / Admin / Staff User roles if missing (default
 *    permissions are applied only on first creation - later grants/revokes
 *    made through the API are never overwritten),
 *  - creates the first super admin account if no user has that email yet
 *    (an existing account's password is never reset).
 */
async function main() {
  for (const p of PERMISSION_CATALOG) {
    await prisma.permission.upsert({
      where: { key: p.key },
      update: { module: p.module, name: p.name, description: p.description },
      create: { key: p.key, module: p.module, name: p.name, description: p.description },
    });
  }
  const permissionIds = new Map(
    (await prisma.permission.findMany({ select: { id: true, key: true } })).map((p) => [p.key, p.id])
  );

  async function ensureRole(
    code: string,
    name: string,
    description: string,
    options: { isSuperAdmin?: boolean; permissions?: PermissionKey[] }
  ) {
    const existing = await prisma.role.findUnique({ where: { code } });
    if (existing) return existing;
    return prisma.role.create({
      data: {
        code,
        name,
        description,
        isSystem: true,
        isSuperAdmin: options.isSuperAdmin ?? false,
        permissions: {
          create: (options.permissions ?? []).map((key) => ({ permissionId: permissionIds.get(key)! })),
        },
      },
    });
  }

  const superAdminRole = await ensureRole(
    SYSTEM_ROLE_CODES.SUPER_ADMIN,
    "Super Admin",
    "Full access to everything, including roles and permissions",
    { isSuperAdmin: true }
  );
  const adminRole = await ensureRole(SYSTEM_ROLE_CODES.ADMIN, "Admin", "Manages users, employees, branches and system settings", {
    permissions: DEFAULT_ROLE_PERMISSIONS.ADMIN,
  });
  const staffRole = await ensureRole(SYSTEM_ROLE_CODES.STAFF_USER, "Staff User", "Day-to-day employee management", {
    permissions: DEFAULT_ROLE_PERMISSIONS.STAFF_USER,
  });

  const email = (process.env.SEED_SUPER_ADMIN_EMAIL ?? "superadmin@cleaner.test").trim().toLowerCase();
  const password = process.env.SEED_SUPER_ADMIN_PASSWORD ?? "SuperAdmin@12345";

  let superAdmin = await prisma.user.findUnique({ where: { email } });
  let createdSuperAdmin = false;
  if (!superAdmin) {
    superAdmin = await prisma.user.create({
      data: {
        name: "Super Administrator",
        email,
        passwordHash: await bcrypt.hash(password, 10),
        roleId: superAdminRole.id,
      },
    });
    createdSuperAdmin = true;
  }

  console.log("Seed complete:");
  console.log(`  Permissions: ${PERMISSION_CATALOG.length}`);
  console.log(`  Roles: ${superAdminRole.name}, ${adminRole.name}, ${staffRole.name}`);
  console.log(
    createdSuperAdmin
      ? `  Super admin created: ${superAdmin.email} / ${password}`
      : `  Super admin already exists: ${superAdmin.email} (password unchanged)`
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
