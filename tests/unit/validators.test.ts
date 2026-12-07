import { test } from "node:test";
import assert from "node:assert/strict";
import {
  employeeCreateSchema,
  employeeUpdateSchema,
  branchCreateSchema,
  branchUpdateSchema,
  systemConfigCreateSchema,
  userCreateSchema,
  rolePermissionsChangeSchema,
  validateConfigValue,
  normalizeEnumParam,
  genders,
} from "../../src/lib/validators";

const validEmployee = {
  epfNo: "EPF-001",
  serviceNo: "SN-001",
  name: "Nimal Perera",
  nic: "851234567v",
  appointDate: "2024-03-15",
  gender: "MALE",
  branchId: "branch-1",
};

test("employee: accepts a valid employee, upper-cases the NIC and parses the appoint date", () => {
  const result = employeeCreateSchema.parse(validEmployee);
  assert.equal(result.nic, "851234567V");
  assert.equal(result.appointDate.toISOString(), "2024-03-15T00:00:00.000Z");
});

test("employee: accepts the new 12-digit NIC format", () => {
  assert.equal(employeeCreateSchema.safeParse({ ...validEmployee, nic: "198512345678" }).success, true);
});

test("employee: rejects an invalid NIC", () => {
  assert.equal(employeeCreateSchema.safeParse({ ...validEmployee, nic: "12345" }).success, false);
});

test("employee: requires a branch", () => {
  const noBranch: Record<string, unknown> = { ...validEmployee };
  delete noBranch.branchId;
  assert.equal(employeeCreateSchema.safeParse(noBranch).success, false);
});

test("employee: rejects a malformed appoint date", () => {
  assert.equal(employeeCreateSchema.safeParse({ ...validEmployee, appointDate: "15/03/2024" }).success, false);
  assert.equal(employeeCreateSchema.safeParse({ ...validEmployee, appointDate: "2024-13-45" }).success, false);
});

test("employee update: absent optional fields stay absent (PATCH must not clear them)", () => {
  const result = employeeUpdateSchema.parse({ name: "New Name" });
  assert.deepEqual(Object.keys(result), ["name"]);
});

test("employee update: empty string clears an optional field", () => {
  const result = employeeUpdateSchema.parse({ mobileNumber: "" });
  assert.equal(result.mobileNumber, null);
});

test("branch: contact details are optional, name/address/city are required", () => {
  assert.equal(branchCreateSchema.safeParse({ name: "Colombo", address: "1 Main St", city: "Colombo" }).success, true);
  assert.equal(branchCreateSchema.safeParse({ name: "Colombo" }).success, false);
  assert.equal(
    branchCreateSchema.safeParse({ name: "Colombo", address: "1 Main St", city: "Colombo", email: "not-an-email" }).success,
    false
  );
});

test("branch update: absent contact details stay absent", () => {
  assert.deepEqual(branchUpdateSchema.parse({ city: "Kandy" }), { city: "Kandy" });
});

test("user: requires a password with a letter and a number, lower-cases the email", () => {
  const base = { name: "Kamal", email: "Kamal@Example.com", roleId: "r1" };
  assert.equal(userCreateSchema.safeParse({ ...base, password: "short1" }).success, false);
  assert.equal(userCreateSchema.safeParse({ ...base, password: "onlyletters" }).success, false);
  const ok = userCreateSchema.parse({ ...base, password: "Password123" });
  assert.equal(ok.email, "kamal@example.com");
});

test("system config: key is upper-cased, value is validated against its type", () => {
  const ok = systemConfigCreateSchema.parse({ key: "max_shift_hours", displayName: "Max shift hours", value: 8, valueType: "NUMBER" });
  assert.equal(ok.key, "MAX_SHIFT_HOURS");
  assert.equal(ok.value, "8");

  assert.equal(
    systemConfigCreateSchema.safeParse({ key: "MAX", displayName: "x", value: "abc", valueType: "NUMBER" }).success,
    false
  );
  assert.equal(
    systemConfigCreateSchema.safeParse({ key: "FLAG", displayName: "x", value: "yes", valueType: "BOOLEAN" }).success,
    false
  );
  assert.equal(systemConfigCreateSchema.parse({ key: "NOTE", displayName: "x", value: "hi" }).valueType, "STRING");
});

test("validateConfigValue covers every type", () => {
  assert.equal(validateConfigValue("NUMBER", "3.5"), null);
  assert.notEqual(validateConfigValue("NUMBER", ""), null);
  assert.equal(validateConfigValue("BOOLEAN", "false"), null);
  assert.equal(validateConfigValue("JSON", '{"a":1}'), null);
  assert.notEqual(validateConfigValue("JSON", "{a:1}"), null);
  assert.equal(validateConfigValue("STRING", "anything"), null);
});

test("role permission change: needs something to do and no overlap", () => {
  assert.equal(rolePermissionsChangeSchema.safeParse({}).success, false);
  assert.equal(rolePermissionsChangeSchema.safeParse({ grant: ["a"], revoke: ["a"] }).success, false);
  assert.equal(rolePermissionsChangeSchema.safeParse({ grant: ["a"] }).success, true);
});

test("normalizeEnumParam", () => {
  assert.deepEqual(normalizeEnumParam(null, genders), { value: undefined, invalid: false });
  assert.deepEqual(normalizeEnumParam("female", genders), { value: "FEMALE", invalid: false });
  assert.deepEqual(normalizeEnumParam("x", genders), { value: undefined, invalid: true });
});
