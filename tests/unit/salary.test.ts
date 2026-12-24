import { test } from "node:test";
import assert from "node:assert/strict";
import {
  calculateSalary,
  currentPeriod,
  previousPeriod,
  DEFAULT_SALARY_RULES,
  diffCalculation,
  SALARY_CALCULATION_KEYS,
  validateSalaryRules,
  type SalaryInput,
} from "../../src/lib/salary-calc";
import { salarySaveSchema, validateKnownConfig } from "../../src/lib/validators";
import { codeFromName } from "../../src/lib/employee-types";

// The frontend's original, hard-coded formula (cleaner-fe lib/mock/salaries.ts
// before the constants moved to SALARY_RULES), copied verbatim. With the
// default rules the backend must produce exactly the same numbers.
const round2 = (n: number) => Math.round(n * 100) / 100;
function originalFrontendCalc(dailyRate: number, days: SalaryInput) {
  const normalPay = round2(dailyRate * days.workedDays);
  const poyaRate = round2(dailyRate * 0.5);
  const poyaPay = round2(poyaRate * days.poyaDays);
  const extraPoyaRate = round2(dailyRate * 1.5);
  const extraPoyaPay = round2(extraPoyaRate * days.extraPoyaDays);
  const sundayRate = round2(dailyRate * 1.5);
  const sundayPay = round2(sundayRate * days.sundayDays);
  const leaveRate = round2(dailyRate * 1);
  const leavePay = round2(leaveRate * days.leaveDays);
  const mercantileRate = round2(dailyRate);
  const mercantilePay = round2(mercantileRate * days.mercantileDays);
  const companyHolidayRate = round2(dailyRate);
  const companyHolidayPay = round2(companyHolidayRate * days.companyHolidayDays);
  const deepCleaningRate = round2(dailyRate * 2.5);
  const deepCleaningPay = round2(deepCleaningRate * days.deepCleaningDays);
  const nightShiftRate = round2(dailyRate / 2);
  const nightShiftPay = round2(nightShiftRate * days.nightShiftDays);
  const ot1Rate = round2((dailyRate / 8) * 1.5);
  const ot1Pay = round2(ot1Rate * days.ot1Hours);
  const ot2Rate = round2((dailyRate / 8) * 2);
  const ot2Pay = round2(ot2Rate * days.ot2Hours);
  const dayPay = round2(normalPay + poyaPay + extraPoyaPay + sundayPay + mercantilePay + companyHolidayPay + nightShiftPay);
  const epf = round2(dayPay * 0.08);
  const afterEpf = round2(dayPay - epf);
  return {
    normalPay, poyaRate, poyaPay, extraPoyaRate, extraPoyaPay, sundayRate, sundayPay, leaveRate, leavePay,
    mercantileRate, mercantilePay, companyHolidayRate, companyHolidayPay, deepCleaningRate, deepCleaningPay,
    nightShiftRate, nightShiftPay, ot1Rate, ot1Pay, ot2Rate, ot2Pay, dayPay, epf, afterEpf,
    epfEmployer: round2(dayPay * 0.12),
    etfEmployer: round2(dayPay * 0.03),
    totalBeforeDeductions: round2(afterEpf + leavePay + deepCleaningPay + ot1Pay + ot2Pay + days.incentive + days.allowance + days.arrears + days.bypart),
    totalDeductions: round2(days.welfareDeduction + days.advanceDeduction + days.shanthaStoresDeduction + days.singerDeduction),
    netSalary: round2(afterEpf + leavePay + deepCleaningPay + ot1Pay + ot2Pay + days.incentive + days.allowance + days.arrears + days.bypart - days.welfareDeduction - days.advanceDeduction - days.shanthaStoresDeduction - days.singerDeduction),
  };
}

const sample: SalaryInput = {
  workedDays: 24, poyaDays: 1, extraPoyaDays: 1, sundayDays: 2, leaveDays: 1, mercantileDays: 1,
  companyHolidayDays: 0, deepCleaningDays: 2, nightShiftDays: 4, ot1Hours: 12.5, ot2Hours: 4,
  incentive: 2500, allowance: 1000, arrears: 0, bypart: 1200,
  welfareDeduction: 200, advanceDeduction: 5000, shanthaStoresDeduction: 0, singerDeduction: 0, otherDeduction: 0,
};

test("salary: default rules reproduce the frontend's original formula exactly", () => {
  // Seeded pseudo-random inputs, including awkward rates that hit .xx5 rounding.
  let seed = 42;
  const rand = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2 ** 31), seed % n);
  for (let i = 0; i < 2000; i++) {
    const rate = rand(500000) / 100 + 1; // 1.00 .. 5001.00
    const d: SalaryInput = {
      workedDays: rand(32), poyaDays: rand(6), extraPoyaDays: rand(6), sundayDays: rand(6), leaveDays: rand(32),
      mercantileDays: rand(11), companyHolidayDays: rand(32), deepCleaningDays: rand(32), nightShiftDays: rand(32),
      ot1Hours: rand(3001) / 10, ot2Hours: rand(3001) / 10,
      incentive: rand(1000000) / 100, allowance: rand(1000000) / 100, arrears: rand(1000000) / 100, bypart: rand(1000000) / 100,
      welfareDeduction: rand(100000) / 100, advanceDeduction: rand(100000) / 100,
      shanthaStoresDeduction: rand(100000) / 100, singerDeduction: rand(100000) / 100,
      otherDeduction: 0, // not in the original formula
    };
    assert.deepEqual(calculateSalary(rate, DEFAULT_SALARY_RULES, d), originalFrontendCalc(rate, d), `rate ${rate}`);
  }
});

test("salary: rules change the result; diffCalculation names the mismatched fields", () => {
  const base = calculateSalary(1500, DEFAULT_SALARY_RULES, sample);
  assert.equal(base.dayPay, 1500 * 24 + 750 + 2250 + 2 * 2250 + 1500 + 4 * 750);
  assert.deepEqual(diffCalculation(base, base), []);

  const richer = calculateSalary(1500, { ...DEFAULT_SALARY_RULES, sundayMultiplier: 2 }, sample);
  const diffs = diffCalculation(base, richer);
  assert.ok(diffs.some((d) => d.startsWith("sundayRate")));
  assert.ok(diffs.some((d) => d.startsWith("netSalary")));

  assert.deepEqual(diffCalculation({ ...base, netSalary: base.netSalary + 0.004 }, base), []);
  assert.equal(diffCalculation({ ...base, netSalary: base.netSalary + 0.01 }, base).length, 1);
});

test("salary: SALARY_RULES validation", () => {
  assert.equal(validateSalaryRules(DEFAULT_SALARY_RULES), null);
  const missing: Partial<typeof DEFAULT_SALARY_RULES> = { ...DEFAULT_SALARY_RULES };
  delete missing.sundayMultiplier;
  assert.match(validateSalaryRules(missing) ?? "", /Missing: sundayMultiplier/);
  assert.match(validateSalaryRules({ ...DEFAULT_SALARY_RULES, extra: 1 }) ?? "", /Unknown keys/);
  assert.notEqual(validateSalaryRules({ ...DEFAULT_SALARY_RULES, hoursPerDay: 0 }), null);
  assert.notEqual(validateSalaryRules({ ...DEFAULT_SALARY_RULES, epfEmployeeRate: 8 }), null);
  assert.notEqual(validateSalaryRules({ ...DEFAULT_SALARY_RULES, poyaDayMultiplier: "0.5" }), null);

  assert.equal(validateKnownConfig("SALARY_RULES", "JSON", JSON.stringify(DEFAULT_SALARY_RULES)), null);
  assert.notEqual(validateKnownConfig("SALARY_RULES", "STRING", JSON.stringify(DEFAULT_SALARY_RULES)), null);
});

test("salary save schema: same limits as the form", () => {
  const calculation = calculateSalary(1500, DEFAULT_SALARY_RULES, sample);
  const valid = { status: "DRAFT", dailyRate: 1500, ...sample, calculation };
  assert.equal(salarySaveSchema.safeParse(valid).success, true);

  const bad = (patch: Record<string, unknown>) => salarySaveSchema.safeParse({ ...valid, ...patch }).success;
  assert.equal(bad({ status: "PAID" }), false);
  assert.equal(bad({ workedDays: 32 }), false);
  assert.equal(bad({ workedDays: 2.5 }), false);
  assert.equal(bad({ poyaDays: 6 }), false);
  assert.equal(bad({ mercantileDays: 11 }), false);
  assert.equal(bad({ ot1Hours: 301 }), false);
  assert.equal(bad({ ot1Hours: 1.25 }), false);
  assert.equal(bad({ ot1Hours: 0.1 + 0.2 }), true); // float noise is fine
  assert.equal(bad({ incentive: -1 }), false);
  assert.equal(bad({ incentive: 10.005 }), false);
  assert.equal(bad({ incentive: "100" }), false);
  assert.equal(bad({ calculation: undefined }), false);
  const partial: Partial<typeof calculation> = { ...calculation };
  delete partial.netSalary;
  assert.equal(bad({ calculation: partial }), false);
  assert.equal(SALARY_CALCULATION_KEYS.length, Object.keys(calculation).length);
});

test("currentPeriod uses Sri Lanka time", () => {
  // 2026-01-31 20:00 UTC is already 1 Feb in Colombo (UTC+5:30).
  assert.equal(currentPeriod(new Date("2026-01-31T20:00:00Z")), "2026-02");
  assert.equal(currentPeriod(new Date("2026-01-31T18:00:00Z")), "2026-01");
});

test("codeFromName matches the data migration's rule", () => {
  assert.equal(codeFromName("Cleaner"), "CLEANER");
  assert.equal(codeFromName(" Senior Cleaner (Night) "), "SENIOR_CLEANER_NIGHT");
  assert.equal(codeFromName("1st shift"), "T_1ST_SHIFT");
});

test("salary: other deduction is part of total deductions and comes off net salary", () => {
  const without = calculateSalary(1500, DEFAULT_SALARY_RULES, sample);
  const withOther = calculateSalary(1500, DEFAULT_SALARY_RULES, { ...sample, otherDeduction: 750.25 });
  assert.equal(withOther.totalDeductions, Math.round((without.totalDeductions + 750.25) * 100) / 100);
  assert.equal(withOther.netSalary, Math.round((without.netSalary - 750.25) * 100) / 100);
  assert.equal(withOther.dayPay, without.dayPay); // gross and EPF unaffected
  assert.equal(withOther.epf, without.epf);
  // Optional in the save schema (defaults to 0) so existing clients keep working.
  const calculation = without;
  const noOther: Partial<SalaryInput> = { ...sample };
  delete noOther.otherDeduction;
  const parsed = salarySaveSchema.parse({ status: "DRAFT", dailyRate: 1500, ...noOther, calculation });
  assert.equal(parsed.otherDeduction, 0);
  assert.equal(salarySaveSchema.safeParse({ status: "DRAFT", dailyRate: 1500, ...sample, otherDeduction: -1, calculation }).success, false);
});

test("previousPeriod rolls back over the year boundary", () => {
  assert.equal(previousPeriod("2026-12"), "2026-11");
  assert.equal(previousPeriod("2026-10"), "2026-09");
  assert.equal(previousPeriod("2027-01"), "2026-12");
});
