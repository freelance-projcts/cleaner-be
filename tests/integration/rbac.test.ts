import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import {
  startServer,
  stopServer,
  TestClient,
  superAdminClient,
  createUserWithPermissions,
  uniqueEmail,
  unique,
  TEST_PASSWORD,
} from "./helpers";

before(startServer);
after(stopServer);

async function roleIdByCode(client: TestClient, code: string): Promise<string> {
  const { roles } = await (await client.get("/api/roles")).json();
  return roles.find((r: { code: string }) => r.code === code).id;
}

test("seeded roles exist; the super admin role reports every permission", async () => {
  const admin = await superAdminClient();
  const { roles } = await (await admin.get("/api/roles")).json();
  const codes = roles.map((r: { code: string }) => r.code);
  for (const code of ["SUPER_ADMIN", "ADMIN", "STAFF_USER"]) assert.ok(codes.includes(code), code);

  const { permissions } = await (await admin.get("/api/permissions")).json();
  const superAdmin = roles.find((r: { code: string }) => r.code === "SUPER_ADMIN");
  assert.equal(superAdmin.permissions.length, permissions.length);
});

test("endpoint access follows the role's permissions, and grants/revokes apply immediately", async () => {
  const admin = await superAdminClient();
  const { client, roleId } = await createUserWithPermissions(admin, ["employees.view"]);

  const me = await (await client.get("/api/auth/me")).json();
  assert.deepEqual(me.permissions, ["employees.view"]);

  assert.equal((await client.get("/api/employees")).status, 200);
  assert.equal((await client.get("/api/users")).status, 403);
  assert.equal((await client.get("/api/branches")).status, 403);

  const grant = await admin.patch(`/api/roles/${roleId}/permissions`, { grant: ["branches.view"] });
  assert.equal(grant.status, 200);
  assert.equal((await client.get("/api/branches")).status, 200);

  const revoke = await admin.patch(`/api/roles/${roleId}/permissions`, { revoke: ["branches.view", "employees.view"] });
  assert.equal(revoke.status, 200);
  assert.equal((await client.get("/api/branches")).status, 403);
  assert.equal((await client.get("/api/employees")).status, 403);

  const set = await admin.put(`/api/roles/${roleId}/permissions`, { permissionKeys: ["system_configs.view"] });
  assert.equal(set.status, 200);
  assert.deepEqual((await set.json()).role.permissions, ["system_configs.view"]);
  assert.equal((await client.get("/api/system-configs")).status, 200);
});

test("unknown permission keys are rejected", async () => {
  const admin = await superAdminClient();
  const { roleId } = await createUserWithPermissions(admin, []);
  const res = await admin.patch(`/api/roles/${roleId}/permissions`, { grant: ["employees.fly"] });
  assert.equal(res.status, 400);
});

test("a non-super-admin can't grant permissions they don't hold", async () => {
  const admin = await superAdminClient();
  const { client: manager } = await createUserWithPermissions(admin, [
    "roles.view",
    "roles.create",
    "roles.assign_permissions",
    "employees.view",
  ]);
  const { roleId: targetRole } = await createUserWithPermissions(admin, []);

  assert.equal((await manager.patch(`/api/roles/${targetRole}/permissions`, { grant: ["employees.view"] })).status, 200);
  assert.equal((await manager.patch(`/api/roles/${targetRole}/permissions`, { grant: ["users.delete"] })).status, 403);

  const code = unique("R").toUpperCase().replace(/-/g, "_");
  assert.equal((await manager.post("/api/roles", { code, name: code, permissionKeys: ["users.view"] })).status, 403);
});

test("the super admin role's permissions can't be edited and system roles can't be deleted", async () => {
  const admin = await superAdminClient();
  const superRoleId = await roleIdByCode(admin, "SUPER_ADMIN");
  const staffRoleId = await roleIdByCode(admin, "STAFF_USER");
  assert.equal((await admin.put(`/api/roles/${superRoleId}/permissions`, { permissionKeys: [] })).status, 400);
  assert.equal((await admin.delete(`/api/roles/${staffRoleId}`)).status, 403);
});

test("a role held by users can't be deleted; an unused custom role can", async () => {
  const admin = await superAdminClient();
  const { roleId, userId } = await createUserWithPermissions(admin, []);
  assert.equal((await admin.delete(`/api/roles/${roleId}`)).status, 409);
  assert.equal((await admin.delete(`/api/users/${userId}`)).status, 200);
  assert.equal((await admin.delete(`/api/roles/${roleId}`)).status, 200);
});

test("only a super admin can create super admins or manage super admin users", async () => {
  const admin = await superAdminClient();
  const superRoleId = await roleIdByCode(admin, "SUPER_ADMIN");
  const { client: userManager } = await createUserWithPermissions(admin, [
    "users.view",
    "users.create",
    "users.update",
    "users.delete",
  ]);

  const create = await userManager.post("/api/users", {
    name: "Sneaky",
    email: uniqueEmail("sneaky"),
    password: TEST_PASSWORD,
    roleId: superRoleId,
  });
  assert.equal(create.status, 403);

  const { items } = await (await userManager.get(`/api/users?roleId=${superRoleId}`)).json();
  assert.ok(items.length >= 1);
  const superAdminId = items[0].id;
  assert.equal((await userManager.patch(`/api/users/${superAdminId}`, { isActive: false })).status, 403);
  assert.equal((await userManager.delete(`/api/users/${superAdminId}`)).status, 403);
  assert.equal((await userManager.post(`/api/users/${superAdminId}/reset-password`, { newPassword: "Hacked12345" })).status, 403);
});

test("users can't change their own role, deactivate or delete themselves", async () => {
  const admin = await superAdminClient();
  const { client, userId } = await createUserWithPermissions(admin, ["users.view", "users.update", "users.delete"]);
  const staffRoleId = await roleIdByCode(admin, "STAFF_USER");
  assert.equal((await client.patch(`/api/users/${userId}`, { roleId: staffRoleId })).status, 403);
  assert.equal((await client.patch(`/api/users/${userId}`, { isActive: false })).status, 403);
  assert.equal((await client.delete(`/api/users/${userId}`)).status, 403);
});

test("deactivating a user or resetting their password revokes their sessions", async () => {
  const admin = await superAdminClient();
  const { client, userId, email } = await createUserWithPermissions(admin, ["employees.view"]);
  assert.equal((await client.get("/api/employees")).status, 200);

  assert.equal((await admin.post(`/api/users/${userId}/reset-password`, { newPassword: "Reset12345" })).status, 200);
  assert.equal((await client.get("/api/employees")).status, 401);
  assert.equal((await client.login(email, "Reset12345")).status, 200);
  assert.equal((await client.get("/api/employees")).status, 200);

  assert.equal((await admin.patch(`/api/users/${userId}`, { isActive: false })).status, 200);
  assert.equal((await client.get("/api/employees")).status, 401);
  assert.equal((await new TestClient().login(email, "Reset12345")).status, 403);

  assert.equal((await admin.patch(`/api/users/${userId}`, { isActive: true })).status, 200);
  assert.equal((await new TestClient().login(email, "Reset12345")).status, 200);
});

test("user list supports search and pagination; duplicate emails are rejected", async () => {
  const admin = await superAdminClient();
  const { email } = await createUserWithPermissions(admin, []);
  const res = await admin.get(`/api/users?search=${encodeURIComponent(email)}&page=1&pageSize=5`);
  const body = await res.json();
  assert.equal(body.total, 1);
  assert.equal(body.items[0].email, email);
  assert.equal(body.pageSize, 5);

  const { roles } = await (await admin.get("/api/roles")).json();
  const dup = await admin.post("/api/users", { name: "Dup", email, password: TEST_PASSWORD, roleId: roles[0].id });
  assert.equal(dup.status, 409);
});
