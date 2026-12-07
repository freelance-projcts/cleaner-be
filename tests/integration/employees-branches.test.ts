import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer, stopServer, TestClient, superAdminClient, createUserWithPermissions, unique, uniqueNic } from "./helpers";

before(startServer);
after(stopServer);

async function createBranch(client: TestClient, extra: Record<string, unknown> = {}) {
  const res = await client.post("/api/branches", { name: unique("Branch"), address: "12 Galle Road", city: "Colombo", ...extra });
  assert.equal(res.status, 201, await res.clone().text());
  return (await res.json()).branch;
}

function employeePayload(branchId: string, extra: Record<string, unknown> = {}) {
  return {
    epfNo: unique("EPF"),
    serviceNo: unique("SN"),
    name: "Sunil Fernando",
    nic: uniqueNic(),
    appointDate: "2023-06-01",
    address: "45 Lake Road, Kandy",
    mobileNumber: "0771234567",
    gender: "MALE",
    branchId,
    ...extra,
  };
}

test("branch CRUD; contact details are optional; names are unique", async () => {
  const admin = await superAdminClient();
  const branch = await createBranch(admin);
  assert.equal(branch.contactNumber, null);
  assert.equal(branch.employeeCount, 0);

  const dup = await admin.post("/api/branches", { name: branch.name, address: "x", city: "y" });
  assert.equal(dup.status, 409);

  const patched = await admin.patch(`/api/branches/${branch.id}`, { contactNumber: "0112345678", email: "colombo@cleaner.test" });
  assert.equal(patched.status, 200);
  const updated = (await patched.json()).branch;
  assert.equal(updated.contactNumber, "0112345678");
  assert.equal(updated.city, "Colombo");

  const list = await (await admin.get(`/api/branches?search=${encodeURIComponent(branch.name)}`)).json();
  assert.equal(list.total, 1);

  const all = await (await admin.get("/api/branches?all=true")).json();
  assert.ok(all.items.length >= 1);

  assert.equal((await admin.delete(`/api/branches/${branch.id}`)).status, 200);
  assert.equal((await admin.get(`/api/branches/${branch.id}`)).status, 404);
});

test("employee CRUD with branch assignment and transfer", async () => {
  const admin = await superAdminClient();
  const colombo = await createBranch(admin);
  const kandy = await createBranch(admin, { city: "Kandy" });

  const payload = employeePayload(colombo.id);
  const created = await admin.post("/api/employees", payload);
  assert.equal(created.status, 201, await created.clone().text());
  const employee = (await created.json()).employee;
  assert.equal(employee.branch.id, colombo.id);
  assert.equal(employee.appointDate.slice(0, 10), "2023-06-01");

  const moved = await admin.patch(`/api/employees/${employee.id}`, { branchId: kandy.id });
  assert.equal(moved.status, 200);
  const movedBody = (await moved.json()).employee;
  assert.equal(movedBody.branch.id, kandy.id);
  assert.equal(movedBody.mobileNumber, "0771234567", "PATCH must not clear fields it didn't send");

  const byBranch = await (await admin.get(`/api/employees?branchId=${kandy.id}`)).json();
  assert.equal(byBranch.total, 1);

  const byEpf = await (await admin.get(`/api/employees?search=${encodeURIComponent(payload.epfNo)}`)).json();
  assert.equal(byEpf.total, 1);

  const byGender = await (await admin.get(`/api/employees?branchId=${kandy.id}&gender=female`)).json();
  assert.equal(byGender.total, 0);

  // Branch with employees can't be deleted.
  assert.equal((await admin.delete(`/api/branches/${kandy.id}`)).status, 409);

  assert.equal((await admin.delete(`/api/employees/${employee.id}`)).status, 200);
  assert.equal((await admin.delete(`/api/branches/${kandy.id}`)).status, 200);
  assert.equal((await admin.delete(`/api/branches/${colombo.id}`)).status, 200);
});

test("employee validation: unique EPF/Service No/NIC, existing branch, valid NIC", async () => {
  const admin = await superAdminClient();
  const branch = await createBranch(admin);
  const first = employeePayload(branch.id);
  assert.equal((await admin.post("/api/employees", first)).status, 201);

  const dupEpf = await admin.post("/api/employees", employeePayload(branch.id, { epfNo: first.epfNo }));
  assert.equal(dupEpf.status, 409);
  assert.match((await dupEpf.json()).error, /EPF No/);

  const dupNic = await admin.post("/api/employees", employeePayload(branch.id, { nic: first.nic }));
  assert.equal(dupNic.status, 409);
  assert.match((await dupNic.json()).error, /NIC/);

  assert.equal((await admin.post("/api/employees", employeePayload("no-such-branch"))).status, 400);
  assert.equal((await admin.post("/api/employees", employeePayload(branch.id, { nic: "abc" }))).status, 400);
});

test("a staff-style role can manage employees but not delete them or touch branches", async () => {
  const admin = await superAdminClient();
  const branch = await createBranch(admin);
  const { client: staff } = await createUserWithPermissions(admin, [
    "employees.view",
    "employees.create",
    "employees.update",
    "branches.view",
  ]);

  const created = await staff.post("/api/employees", employeePayload(branch.id));
  assert.equal(created.status, 201);
  const { employee } = await created.json();
  assert.equal((await staff.delete(`/api/employees/${employee.id}`)).status, 403);
  assert.equal((await staff.post("/api/branches", { name: unique("B"), address: "a", city: "b" })).status, 403);
  assert.equal((await staff.get("/api/branches")).status, 200);
});
