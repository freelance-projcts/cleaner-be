import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer, stopServer, superAdminClient, unique } from "./helpers";

before(startServer);
after(stopServer);

function uniqueKey(prefix: string) {
  return unique(prefix).toUpperCase().replace(/-/g, "_");
}

test("system config CRUD with typed values", async () => {
  const admin = await superAdminClient();
  const key = uniqueKey("MAX_SHIFT_HOURS");

  const created = await admin.post("/api/system-configs", {
    key,
    displayName: "Maximum shift hours",
    value: 8,
    valueType: "NUMBER",
    description: "Longest shift an employee can be scheduled for",
  });
  assert.equal(created.status, 201, await created.clone().text());
  const { config } = await created.json();
  assert.equal(config.value, "8");
  assert.equal(config.typedValue, 8);

  assert.equal((await admin.post("/api/system-configs", { key, displayName: "Dup", value: "1" })).status, 409);

  const list = await (await admin.get(`/api/system-configs?key=${key}`)).json();
  assert.equal(list.total, 1);

  const bad = await admin.patch(`/api/system-configs/${config.id}`, { value: "eight" });
  assert.equal(bad.status, 400);

  const rekey = await admin.patch(`/api/system-configs/${config.id}`, { key: "OTHER" });
  assert.equal(rekey.status, 400);

  const updated = await admin.patch(`/api/system-configs/${config.id}`, { value: "10", displayName: "Max hours" });
  assert.equal(updated.status, 200);
  const body = (await updated.json()).config;
  assert.equal(body.typedValue, 10);
  assert.equal(body.description, "Longest shift an employee can be scheduled for");

  const retyped = await admin.patch(`/api/system-configs/${config.id}`, { valueType: "JSON", value: '{"weekday":8,"weekend":6}' });
  assert.equal(retyped.status, 200);
  assert.deepEqual((await retyped.json()).config.typedValue, { weekday: 8, weekend: 6 });

  assert.equal((await admin.delete(`/api/system-configs/${config.id}`)).status, 200);
  assert.equal((await admin.get(`/api/system-configs/${config.id}`)).status, 404);
});

test("boolean configs only accept true/false", async () => {
  const admin = await superAdminClient();
  const bad = await admin.post("/api/system-configs", {
    key: uniqueKey("FLAG"),
    displayName: "Flag",
    value: "yes",
    valueType: "BOOLEAN",
  });
  assert.equal(bad.status, 400);

  const ok = await admin.post("/api/system-configs", {
    key: uniqueKey("FLAG"),
    displayName: "Flag",
    value: true,
    valueType: "BOOLEAN",
  });
  assert.equal(ok.status, 201);
  const { config } = await ok.json();
  assert.equal(config.typedValue, true);
  await admin.delete(`/api/system-configs/${config.id}`);
});
