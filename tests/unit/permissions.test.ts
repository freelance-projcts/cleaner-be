import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PERMISSIONS,
  PERMISSION_CATALOG,
  ALL_PERMISSION_KEYS,
  DEFAULT_ROLE_PERMISSIONS,
  isPermissionKey,
} from "../../src/lib/permissions";
import { permissionMatrix } from "../../src/lib/roles";
import { parseConfigValue } from "../../src/lib/system-config";
import { durationToSeconds } from "../../src/lib/auth";

test("every PERMISSIONS constant is in the catalog exactly once", () => {
  const catalogKeys = PERMISSION_CATALOG.map((p) => p.key);
  assert.equal(new Set(catalogKeys).size, catalogKeys.length, "duplicate keys in catalog");
  for (const key of Object.values(PERMISSIONS)) {
    assert.ok(catalogKeys.includes(key), `${key} missing from catalog`);
  }
});

test("default role permissions only use catalog keys", () => {
  for (const keys of Object.values(DEFAULT_ROLE_PERMISSIONS)) {
    for (const key of keys) assert.ok(isPermissionKey(key), key);
  }
});

test("staff users can't manage users, roles or system config by default", () => {
  const staff = DEFAULT_ROLE_PERMISSIONS.STAFF_USER as string[];
  assert.ok(!staff.some((k) => k.startsWith("users.") || k.startsWith("roles.") || k.startsWith("system_configs.")));
});

test("permissionMatrix groups the catalog by module and flags granted keys", () => {
  const matrix = permissionMatrix([PERMISSIONS.EMPLOYEES_VIEW]);
  const total = matrix.reduce((sum, m) => sum + m.permissions.length, 0);
  assert.equal(total, ALL_PERMISSION_KEYS.length);
  const employees = matrix.find((m) => m.module === "employees")!;
  assert.equal(employees.permissions.find((p) => p.key === PERMISSIONS.EMPLOYEES_VIEW)!.granted, true);
  assert.equal(employees.permissions.find((p) => p.key === PERMISSIONS.EMPLOYEES_DELETE)!.granted, false);
});

test("parseConfigValue converts to the declared type", () => {
  assert.equal(parseConfigValue("NUMBER", "8"), 8);
  assert.equal(parseConfigValue("BOOLEAN", "true"), true);
  assert.deepEqual(parseConfigValue("JSON", '{"a":[1,2]}'), { a: [1, 2] });
  assert.equal(parseConfigValue("STRING", "x"), "x");
});

test("durationToSeconds", () => {
  assert.equal(durationToSeconds("4h"), 4 * 3600);
  assert.equal(durationToSeconds("30m"), 1800);
  assert.equal(durationToSeconds("7d"), 7 * 86400);
  assert.equal(durationToSeconds("2"), 7200);
});
