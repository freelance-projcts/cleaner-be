import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import {
  startServer,
  stopServer,
  TestClient,
  superAdminClient,
  createUserWithPermissions,
  SUPER_ADMIN_EMAIL,
  SUPER_ADMIN_PASSWORD,
  TEST_PASSWORD,
} from "./helpers";

before(startServer);
after(stopServer);

test("login rejects a wrong password with 401", async () => {
  const client = new TestClient();
  const res = await client.login(SUPER_ADMIN_EMAIL, "wrong-password-1");
  assert.equal(res.status, 401);
});

test("login returns the user (no password hash), every permission for a super admin, and a token", async () => {
  const client = new TestClient();
  const res = await client.login(SUPER_ADMIN_EMAIL.toUpperCase(), SUPER_ADMIN_PASSWORD);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.user.email, SUPER_ADMIN_EMAIL);
  assert.equal(body.user.role.isSuperAdmin, true);
  assert.equal(body.user.passwordHash, undefined);
  assert.ok(body.permissions.includes("roles.assign_permissions"));
  assert.ok(typeof body.token === "string" && body.token.length > 20);
});

test("unauthenticated requests get 401; /api/auth/me returns user: null", async () => {
  const client = new TestClient();
  assert.equal((await client.get("/api/users")).status, 401);
  assert.equal((await client.get("/api/employees")).status, 401);
  const me = await (await client.get("/api/auth/me")).json();
  assert.equal(me.user, null);
});

test("a Bearer token works instead of the cookie", async () => {
  const login = await (await new TestClient().login(SUPER_ADMIN_EMAIL, SUPER_ADMIN_PASSWORD)).json();
  const client = new TestClient();
  client.bearer = login.token;
  const res = await client.get("/api/auth/me");
  assert.equal(res.status, 200);
  assert.equal((await res.json()).user.email, SUPER_ADMIN_EMAIL);
});

test("logout clears the session cookie", async () => {
  const client = await superAdminClient();
  assert.equal((await client.get("/api/profile")).status, 200);
  await client.post("/api/auth/logout");
  assert.equal((await client.get("/api/profile")).status, 401);
});

test("profile update can't change email or role; change-password revokes other sessions", async () => {
  const admin = await superAdminClient();
  const { client, email } = await createUserWithPermissions(admin, ["employees.view"]);

  const patch = await client.patch("/api/profile", { name: "Renamed User", email: "hacker@x.com", roleId: "anything" });
  assert.equal(patch.status, 200);
  const { user } = await patch.json();
  assert.equal(user.name, "Renamed User");
  assert.equal(user.email, email);

  const otherSession = new TestClient();
  assert.equal((await otherSession.login(email, TEST_PASSWORD)).status, 200);

  const wrong = await client.post("/api/profile/change-password", {
    currentPassword: "nope",
    newPassword: "NewPassword456",
    confirmPassword: "NewPassword456",
  });
  assert.equal(wrong.status, 400);

  const changed = await client.post("/api/profile/change-password", {
    currentPassword: TEST_PASSWORD,
    newPassword: "NewPassword456",
    confirmPassword: "NewPassword456",
  });
  assert.equal(changed.status, 200);

  // The client that changed the password got a fresh cookie; the other session is revoked.
  assert.equal((await client.get("/api/profile")).status, 200);
  assert.equal((await otherSession.get("/api/profile")).status, 401);
  assert.equal((await new TestClient().login(email, "NewPassword456")).status, 200);
});
