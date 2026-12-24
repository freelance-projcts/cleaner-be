/**
 * The permission catalog - the single source of truth for every permission
 * key an endpoint can check. The seed script (`npm run db:seed`) syncs this
 * list into the `permissions` table; roles are then granted/revoked keys from
 * it through the /api/roles endpoints.
 *
 * `*.view` keys double as "visibility" flags: a frontend shows a module's
 * menu/page only when the signed-in user's permissions (from /api/auth/me)
 * include that module's view key.
 */
export const PERMISSIONS = {
  USERS_VIEW: "users.view",
  USERS_CREATE: "users.create",
  USERS_UPDATE: "users.update",
  USERS_DELETE: "users.delete",

  ROLES_VIEW: "roles.view",
  ROLES_CREATE: "roles.create",
  ROLES_UPDATE: "roles.update",
  ROLES_DELETE: "roles.delete",
  ROLES_ASSIGN_PERMISSIONS: "roles.assign_permissions",

  EMPLOYEES_VIEW: "employees.view",
  EMPLOYEES_CREATE: "employees.create",
  EMPLOYEES_UPDATE: "employees.update",
  EMPLOYEES_DELETE: "employees.delete",

  BRANCHES_VIEW: "branches.view",
  BRANCHES_CREATE: "branches.create",
  BRANCHES_UPDATE: "branches.update",
  BRANCHES_DELETE: "branches.delete",

  SALARIES_VIEW: "salaries.view",
  SALARIES_SAVE: "salaries.save",
  SALARIES_CLEAR: "salaries.clear",

  SYSTEM_CONFIGS_VIEW: "system_configs.view",
  SYSTEM_CONFIGS_CREATE: "system_configs.create",
  SYSTEM_CONFIGS_UPDATE: "system_configs.update",
  SYSTEM_CONFIGS_DELETE: "system_configs.delete",
} as const;

export type PermissionKey = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export interface PermissionDefinition {
  key: PermissionKey;
  module: string;
  name: string;
  description: string;
}

export const PERMISSION_CATALOG: PermissionDefinition[] = [
  { key: PERMISSIONS.USERS_VIEW, module: "users", name: "View users", description: "See the user list and user details" },
  { key: PERMISSIONS.USERS_CREATE, module: "users", name: "Create users", description: "Create system users" },
  { key: PERMISSIONS.USERS_UPDATE, module: "users", name: "Update users", description: "Edit users, change their role, activate/deactivate them and reset their passwords" },
  { key: PERMISSIONS.USERS_DELETE, module: "users", name: "Delete users", description: "Delete system users" },

  { key: PERMISSIONS.ROLES_VIEW, module: "roles", name: "View roles", description: "See roles and the permissions each role holds" },
  { key: PERMISSIONS.ROLES_CREATE, module: "roles", name: "Create roles", description: "Create new roles" },
  { key: PERMISSIONS.ROLES_UPDATE, module: "roles", name: "Update roles", description: "Rename roles and edit their descriptions" },
  { key: PERMISSIONS.ROLES_DELETE, module: "roles", name: "Delete roles", description: "Delete roles that no user holds" },
  { key: PERMISSIONS.ROLES_ASSIGN_PERMISSIONS, module: "roles", name: "Grant/revoke role permissions", description: "Grant or remove permissions (visibility and endpoint access) for a role" },

  { key: PERMISSIONS.EMPLOYEES_VIEW, module: "employees", name: "View employees", description: "See the employee list and employee details" },
  { key: PERMISSIONS.EMPLOYEES_CREATE, module: "employees", name: "Create employees", description: "Add employees" },
  { key: PERMISSIONS.EMPLOYEES_UPDATE, module: "employees", name: "Update employees", description: "Edit employees, including moving them to another branch" },
  { key: PERMISSIONS.EMPLOYEES_DELETE, module: "employees", name: "Delete employees", description: "Remove employees" },

  { key: PERMISSIONS.BRANCHES_VIEW, module: "branches", name: "View branches", description: "See the branch list and branch details" },
  { key: PERMISSIONS.BRANCHES_CREATE, module: "branches", name: "Create branches", description: "Add branches" },
  { key: PERMISSIONS.BRANCHES_UPDATE, module: "branches", name: "Update branches", description: "Edit branches" },
  { key: PERMISSIONS.BRANCHES_DELETE, module: "branches", name: "Delete branches", description: "Remove branches that have no employees" },

  { key: PERMISSIONS.SALARIES_VIEW, module: "salaries", name: "View salaries", description: "See monthly salaries and pay sheets" },
  { key: PERMISSIONS.SALARIES_CLEAR, module: "salaries", name: "Clear old salaries", description: "Permanently delete salary records older than last month (this month and last month are kept). Not granted to any role by default." },
  { key: PERMISSIONS.SALARIES_SAVE, module: "salaries", name: "Save salaries", description: "Add and edit draft salaries and mark them completed (completed salaries can only be changed by a super admin)" },

  { key: PERMISSIONS.SYSTEM_CONFIGS_VIEW, module: "system_configs", name: "View system configs", description: "See system configuration variables" },
  { key: PERMISSIONS.SYSTEM_CONFIGS_CREATE, module: "system_configs", name: "Create system configs", description: "Add system configuration variables" },
  { key: PERMISSIONS.SYSTEM_CONFIGS_UPDATE, module: "system_configs", name: "Update system configs", description: "Change system configuration values" },
  { key: PERMISSIONS.SYSTEM_CONFIGS_DELETE, module: "system_configs", name: "Delete system configs", description: "Remove system configuration variables" },
];

export const ALL_PERMISSION_KEYS: PermissionKey[] = PERMISSION_CATALOG.map((p) => p.key);

export function isPermissionKey(value: string): value is PermissionKey {
  return (ALL_PERMISSION_KEYS as string[]).includes(value);
}

/** Role codes created by the seed script. Super admin is identified by Role.isSuperAdmin, never by this code. */
export const SYSTEM_ROLE_CODES = {
  SUPER_ADMIN: "SUPER_ADMIN",
  ADMIN: "ADMIN",
  STAFF_USER: "STAFF_USER",
} as const;

/**
 * Default permissions for the seeded roles. Applied only when the seed creates
 * a role for the first time - after that, the role's permissions are whatever
 * has been granted/revoked through the API, and re-seeding never overwrites them.
 */
export const DEFAULT_ROLE_PERMISSIONS: Record<"ADMIN" | "STAFF_USER", PermissionKey[]> = {
  ADMIN: [
    PERMISSIONS.USERS_VIEW,
    PERMISSIONS.USERS_CREATE,
    PERMISSIONS.USERS_UPDATE,
    PERMISSIONS.USERS_DELETE,
    PERMISSIONS.ROLES_VIEW,
    PERMISSIONS.EMPLOYEES_VIEW,
    PERMISSIONS.EMPLOYEES_CREATE,
    PERMISSIONS.EMPLOYEES_UPDATE,
    PERMISSIONS.EMPLOYEES_DELETE,
    PERMISSIONS.BRANCHES_VIEW,
    PERMISSIONS.BRANCHES_CREATE,
    PERMISSIONS.BRANCHES_UPDATE,
    PERMISSIONS.BRANCHES_DELETE,
    PERMISSIONS.SALARIES_VIEW,
    PERMISSIONS.SALARIES_SAVE,
    PERMISSIONS.SYSTEM_CONFIGS_VIEW,
    PERMISSIONS.SYSTEM_CONFIGS_UPDATE,
  ],
  STAFF_USER: [
    PERMISSIONS.EMPLOYEES_VIEW,
    PERMISSIONS.EMPLOYEES_CREATE,
    PERMISSIONS.EMPLOYEES_UPDATE,
    PERMISSIONS.BRANCHES_VIEW,
  ],
};
