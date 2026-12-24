import bcrypt from "bcryptjs";
import { PERMISSION_CATALOG, DEFAULT_ROLE_PERMISSIONS, SYSTEM_ROLE_CODES, PermissionKey } from "../src/lib/permissions";
import { EMPLOYEE_TYPES_CONFIG_KEY } from "../src/lib/validators";
import { DEFAULT_SALARY_RULES, SALARY_RULES_CONFIG_KEY } from "../src/lib/salary-calc";
// The app's client (node-postgres driver adapter) - connects on networks where
// Prisma's built-in connector can't (see src/lib/prisma.ts).
import { prisma } from "../src/lib/prisma";

/**
 * Idempotent - safe to re-run after every deploy:
 *  - syncs the permission catalog (src/lib/permissions.ts) into the database,
 *  - creates the Super Admin / Admin / Staff User roles if missing (default
 *    permissions are applied only on first creation - later grants/revokes
 *    made through the API are never overwritten),
 *  - creates the first super admin account if no user has that email yet
 *    (an existing account's password is never reset),
 *  - creates the EMPLOYEE_TYPES system config (Cleaner, Supervisor - basic
 *    salaries left unset, since a made-up pay rate is worse than none) if
 *    missing (an existing list is never overwritten),
 *  - creates the SALARY_RULES config (multipliers, EPF/ETF rates) if missing.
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
  const DEFAULT_PASSWORD = "12345";
  const password = process.env.SEED_SUPER_ADMIN_PASSWORD ?? DEFAULT_PASSWORD;
  // The default password is public in this repo - never create a production
  // super admin with it. (Only matters when the account doesn't exist yet.)
  if (process.env.NODE_ENV === "production" && password === DEFAULT_PASSWORD) {
    const exists = await prisma.user.findUnique({ where: { email } });
    if (!exists) {
      throw new Error(
        "Refusing to create the super admin with the default password in production - " +
          "set SEED_SUPER_ADMIN_PASSWORD to a strong, unique password and run the seed again."
      );
    }
  }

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

  const employeeTypes = await prisma.systemConfig.findUnique({ where: { key: EMPLOYEE_TYPES_CONFIG_KEY } });
  if (!employeeTypes) {
    await prisma.systemConfig.create({
      data: {
        key: EMPLOYEE_TYPES_CONFIG_KEY,
        displayName: "Employee types",
        valueType: "JSON",
        value: JSON.stringify([
          { code: "CLEANER", name: "Cleaner", basicSalary: null },
          { code: "SUPERVISOR", name: "Supervisor", basicSalary: null },
        ]),
        description:
          "Every employee type with its daily basic salary (Rs.). code is stored on employees and salaries - never " +
          "change a code in use; name can be renamed freely. basicSalary null = not set yet (salaries can't be saved for that type).",
      },
    });
  }

  const salaryRules = await prisma.systemConfig.findUnique({ where: { key: SALARY_RULES_CONFIG_KEY } });
  if (!salaryRules) {
    await prisma.systemConfig.create({
      data: {
        key: SALARY_RULES_CONFIG_KEY,
        displayName: "Salary calculation rules",
        valueType: "JSON",
        value: JSON.stringify(DEFAULT_SALARY_RULES),
        description:
          "Multipliers of the daily salary (poya, Sunday, leave, mercantile, company holiday, deep cleaning, OT), " +
          "night shift divisor, hours per day, and EPF/ETF rates as fractions (0.08 = 8%). Used to calculate and check every salary.",
      },
    });
  }

  console.log("Seed complete:");
  console.log(`  Permissions: ${PERMISSION_CATALOG.length}`);
  console.log(`  Roles: ${superAdminRole.name}, ${adminRole.name}, ${staffRole.name}`);
  console.log(
    createdSuperAdmin
      ? `  Super admin created: ${superAdmin.email} / ${password}`
      : `  Super admin already exists: ${superAdmin.email} (password unchanged)`
  );
  console.log(
    employeeTypes
      ? `  ${EMPLOYEE_TYPES_CONFIG_KEY} already exists (unchanged)`
      : `  ${EMPLOYEE_TYPES_CONFIG_KEY} created: Cleaner, Supervisor (set their basicSalary in System Configs)`
  );
  console.log(`  ${SALARY_RULES_CONFIG_KEY} ${salaryRules ? "already exists (unchanged)" : "created with default values"}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
