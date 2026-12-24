import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer, stopServer, superAdminClient, createUserWithPermissions, unique, uniqueNic } from "./helpers";
import { calculateSalary, type SalaryInput, type SalaryRules } from "../../src/lib/salary-calc";

before(startServer);
after(stopServer);

// A month far in the past, so test rows don't show up in real payroll months.
const PERIOD = "2000-01";

const inputs: SalaryInput = {
  workedDays: 24, poyaDays: 1, extraPoyaDays: 0, sundayDays: 2, leaveDays: 1, mercantileDays: 1,
  companyHolidayDays: 0, deepCleaningDays: 1, nightShiftDays: 2, ot1Hours: 10.5, ot2Hours: 4,
  incentive: 2500, allowance: 1000, arrears: 0, bypart: 0,
  welfareDeduction: 200, advanceDeduction: 1000, shanthaStoresDeduction: 0, singerDeduction: 0, otherDeduction: 350.5,
};

test("salary save: validated, recalculated, draft -> completed, completed is super-admin only", async () => {
  const admin = await superAdminClient();

  const settingsRes = await admin.get("/api/salaries/settings");
  assert.equal(settingsRes.status, 200);
  const settings = (await settingsRes.json()) as {
    rules: SalaryRules;
    employeeTypes: { code: string; name: string; basicSalary: number | null }[];
  };
  assert.ok(settings.rules, "run `npm run db:seed` to create SALARY_RULES");
  const priced = settings.employeeTypes.find((t) => t.basicSalary !== null);
  assert.ok(priced, "EMPLOYEE_TYPES needs at least one type with a basicSalary");
  const type = priced.code;
  const dailyRate = priced.basicSalary!;

  const branchRes = await admin.post("/api/branches", { name: unique("Payroll"), address: "1 Main St", city: "Colombo" });
  const branch = (await branchRes.json()).branch;
  const empRes = await admin.post("/api/employees", {
    epfNo: unique("EPF"), serviceNo: unique("SN"), name: "Salary Test", nic: uniqueNic(),
    appointDate: "2020-01-01", gender: "FEMALE", employeeType: type, branchId: branch.id,
  });
  assert.equal(empRes.status, 201, await empRes.clone().text());
  const employee = (await empRes.json()).employee;
  const url = `/api/salaries/${employee.id}/${PERIOD}`;

  const calculation = calculateSalary(dailyRate, settings.rules, inputs);
  const body = { status: "DRAFT", dailyRate, ...inputs, calculation };

  // Anything that doesn't match the server's numbers is refused.
  const tampered = await admin.put(url, { ...body, calculation: { ...calculation, netSalary: calculation.netSalary + 100 } });
  assert.equal(tampered.status, 400);
  assert.match((await tampered.json()).error, /netSalary/);
  assert.equal((await admin.put(url, { ...body, dailyRate: dailyRate + 1 })).status, 400);
  assert.equal((await admin.put(url, { ...body, workedDays: 40 })).status, 400);
  assert.equal((await admin.put(`/api/salaries/${employee.id}/2999-01`, body)).status, 400); // future month
  assert.equal((await admin.put(`/api/salaries/${employee.id}/2000-13`, body)).status, 400);
  assert.equal((await admin.get(url)).status, 404);

  // Draft
  const draft = await admin.put(url, body);
  assert.equal(draft.status, 201, await draft.clone().text());
  const saved = (await draft.json()).salary;
  assert.equal(saved.status, "DRAFT");
  assert.equal(saved.netSalary, calculation.netSalary);
  assert.equal(saved.dailyRate, dailyRate);
  assert.equal(saved.ot1Hours, 10.5);
  assert.equal(saved.otherDeduction, 350.5);
  assert.equal(saved.totalDeductions, 1550.5);
  assert.deepEqual(saved.rules, settings.rules);
  assert.equal(saved.completedAt, null);

  // A salaries.save user can edit the draft and complete it...
  const { client: clerk } = await createUserWithPermissions(admin, ["salaries.view", "salaries.save"]);
  const edited = { ...inputs, workedDays: 25 };
  const editBody = { ...body, ...edited, calculation: calculateSalary(dailyRate, settings.rules, edited) };
  assert.equal((await clerk.put(url, editBody)).status, 200);
  const completed = await clerk.put(url, { ...editBody, status: "COMPLETED" });
  assert.equal(completed.status, 200);
  const done = (await completed.json()).salary;
  assert.equal(done.status, "COMPLETED");
  assert.ok(done.completedAt);
  assert.equal(done.completedBy.name, "Test User");

  // ...but not change it afterwards, not even back to draft.
  assert.equal((await clerk.put(url, editBody)).status, 403);
  assert.equal((await clerk.put(url, { ...editBody, status: "COMPLETED" })).status, 403);

  // A super admin can override it (and keeps the original completion stamp).
  const override = await admin.put(url, { ...editBody, status: "COMPLETED", incentive: 3000,
    calculation: calculateSalary(dailyRate, settings.rules, { ...edited, incentive: 3000 }) });
  assert.equal(override.status, 200, await override.clone().text());
  const overridden = (await override.json()).salary;
  assert.equal(overridden.incentive, 3000);
  assert.equal(overridden.completedAt, done.completedAt);

  // Listing and summary
  const list = await (await clerk.get(`/api/salaries?period=${PERIOD}&branchId=${branch.id}`)).json();
  assert.equal(list.items.length, 1);
  assert.equal(list.items[0].salary.status, "COMPLETED");
  const summary = await (await clerk.get(`/api/salaries/summary?period=${PERIOD}`)).json();
  const row = summary.items.find((i: { branch: { id: string } }) => i.branch.id === branch.id);
  assert.deepEqual([row.employees, row.drafts, row.completed, row.totalNet], [1, 0, 1, overridden.netSalary]);

  // All salaries, unpaginated, with the employee-list search fields.
  const all = await (await clerk.get(`/api/salaries/all?period=${PERIOD}&search=${encodeURIComponent(employee.epfNo)}`)).json();
  assert.equal(all.total, 1);
  assert.equal(all.items[0].employee.id, employee.id);
  assert.equal(all.items[0].employee.branch.id, branch.id);
  assert.equal(all.items[0].netSalary, overridden.netSalary);
  const byFilters = await (await clerk.get(`/api/salaries/all?branchId=${branch.id}&status=completed&employeeType=${type}`)).json();
  assert.equal(byFilters.total, 1);
  assert.equal((await (await clerk.get(`/api/salaries/all?branchId=${branch.id}&status=draft`)).json()).total, 0);
  assert.equal((await clerk.get("/api/salaries/all?period=2000-13")).status, 400);

  // Clearing needs salaries.clear (no seeded role has it) - only checked for refusal here, so real data is untouched.
  assert.equal((await clerk.delete("/api/salaries")).status, 403);
  assert.equal((await admin.delete("/api/salaries")).status, 400); // super admin, but no confirmation

  // Payroll history protects the employee.
  assert.equal((await admin.delete(`/api/employees/${employee.id}`)).status, 409);

  // Without salaries.save, no saving at all.
  const { client: viewer } = await createUserWithPermissions(admin, ["salaries.view"]);
  assert.equal((await viewer.put(url, editBody)).status, 403);
  assert.equal((await viewer.get(url)).status, 200);
});
