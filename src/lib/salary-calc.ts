/*
 * Salary calculation (pure - no database access, safe to import anywhere) - the backend's copy of the formula the frontend shows
 * live in the salary form (cleaner-fe lib/salary.ts). The two MUST stay
 * step-for-step identical (same order of operations and rounding): a salary
 * is only saved when the amounts the client sends match what this computes.
 *
 * Every constant comes from System Configs:
 *   EMPLOYEE_TYPES - each type's daily basic salary (see employee-types.ts)
 *   SALARY_RULES   - the multipliers and EPF/ETF rates below
 */

export const SALARY_RULES_CONFIG_KEY = "SALARY_RULES";

export const SALARY_RULE_KEYS = [
  "poyaDayMultiplier",
  "extraPoyaDayMultiplier",
  "sundayMultiplier",
  "leaveDayMultiplier",
  "mercantileDayMultiplier",
  "companyHolidayMultiplier",
  "deepCleaningMultiplier",
  "nightShiftDivisor",
  "hoursPerDay",
  "ot1Multiplier",
  "ot2Multiplier",
  "epfEmployeeRate",
  "epfEmployerRate",
  "etfEmployerRate",
] as const;

export type SalaryRuleKey = (typeof SALARY_RULE_KEYS)[number];
export type SalaryRules = Record<SalaryRuleKey, number>;

/** Starter values for the SALARY_RULES config (used by the seed only - never as a silent fallback). */
export const DEFAULT_SALARY_RULES: SalaryRules = {
  poyaDayMultiplier: 0.5,
  extraPoyaDayMultiplier: 1.5,
  sundayMultiplier: 1.5,
  leaveDayMultiplier: 1,
  mercantileDayMultiplier: 1,
  companyHolidayMultiplier: 1,
  deepCleaningMultiplier: 2.5,
  /** Night shift pay per day = basic / nightShiftDivisor. */
  nightShiftDivisor: 2,
  /** Hourly rate (for OT) = basic / hoursPerDay. */
  hoursPerDay: 8,
  ot1Multiplier: 1.5,
  ot2Multiplier: 2,
  /** Taken off gross salary. */
  epfEmployeeRate: 0.08,
  /** Paid by the company - shown for information, not added to salary. */
  epfEmployerRate: 0.12,
  etfEmployerRate: 0.03,
};

/** Rules that are divisors must be > 0; everything else must be >= 0. */
const DIVISOR_RULES: SalaryRuleKey[] = ["nightShiftDivisor", "hoursPerDay"];
const RATE_RULES: SalaryRuleKey[] = ["epfEmployeeRate", "epfEmployerRate", "etfEmployerRate"];

/** Validate a SALARY_RULES value - returns an error message, or null when valid. */
export function validateSalaryRules(value: unknown): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return `Value must be a JSON object with: ${SALARY_RULE_KEYS.join(", ")}`;
  }
  const obj = value as Record<string, unknown>;
  const missing = SALARY_RULE_KEYS.filter((k) => !(k in obj));
  if (missing.length) return `Missing: ${missing.join(", ")}`;
  const unknown = Object.keys(obj).filter((k) => !(SALARY_RULE_KEYS as readonly string[]).includes(k));
  if (unknown.length) return `Unknown keys: ${unknown.join(", ")}`;
  for (const k of SALARY_RULE_KEYS) {
    const v = obj[k];
    if (typeof v !== "number" || !Number.isFinite(v)) return `${k} must be a number`;
    if (DIVISOR_RULES.includes(k) ? v <= 0 : v < 0) return `${k} must be ${DIVISOR_RULES.includes(k) ? "greater than 0" : "0 or more"}`;
    if (RATE_RULES.includes(k) && v > 1) return `${k} is a fraction (e.g. 0.08 for 8%) and must be at most 1`;
  }
  return null;
}

// ---------------------------------------------------------------- calculation

export const SALARY_DAY_FIELDS = [
  "workedDays",
  "poyaDays",
  "extraPoyaDays",
  "sundayDays",
  "leaveDays",
  "mercantileDays",
  "companyHolidayDays",
  "deepCleaningDays",
  "nightShiftDays",
] as const;
export const SALARY_HOUR_FIELDS = ["ot1Hours", "ot2Hours"] as const;
export const SALARY_AMOUNT_FIELDS = [
  "incentive",
  "allowance",
  "arrears",
  "bypart",
  "welfareDeduction",
  "advanceDeduction",
  /** Late arrival deduction (Rs.). */
  "lateDeduction",
  "singerDeduction",
  /** Any other deduction (Rs.) - taken off net salary like the others. */
  "otherDeduction",
] as const;

export type SalaryInput = Record<
  (typeof SALARY_DAY_FIELDS)[number] | (typeof SALARY_HOUR_FIELDS)[number] | (typeof SALARY_AMOUNT_FIELDS)[number],
  number
>;

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Gross   = basic x worked days + poya, extra poya, Sunday, mercantile, company holiday and night shift pay
 * EPF     = epfEmployeeRate x gross
 * Earnings = gross - EPF + leave pay + deep cleaning pay + OT1 + OT2 + incentive + allowance + arrears + bypart
 * Net     = earnings - (welfare + advance + late + Singer + other deductions)
 * Employer EPF/ETF are informational only (not added to salary).
 */
export function calculateSalary(dailyRate: number, r: SalaryRules, d: SalaryInput) {
  const normalPay = round2(dailyRate * d.workedDays);
  const poyaRate = round2(dailyRate * r.poyaDayMultiplier);
  const poyaPay = round2(poyaRate * d.poyaDays);
  const extraPoyaRate = round2(dailyRate * r.extraPoyaDayMultiplier);
  const extraPoyaPay = round2(extraPoyaRate * d.extraPoyaDays);
  const sundayRate = round2(dailyRate * r.sundayMultiplier);
  const sundayPay = round2(sundayRate * d.sundayDays);
  const leaveRate = round2(dailyRate * r.leaveDayMultiplier);
  const leavePay = round2(leaveRate * d.leaveDays);
  const mercantileRate = round2(dailyRate * r.mercantileDayMultiplier);
  const mercantilePay = round2(mercantileRate * d.mercantileDays);
  const companyHolidayRate = round2(dailyRate * r.companyHolidayMultiplier);
  const companyHolidayPay = round2(companyHolidayRate * d.companyHolidayDays);
  const deepCleaningRate = round2(dailyRate * r.deepCleaningMultiplier);
  const deepCleaningPay = round2(deepCleaningRate * d.deepCleaningDays);
  const nightShiftRate = round2(dailyRate / r.nightShiftDivisor);
  const nightShiftPay = round2(nightShiftRate * d.nightShiftDays);
  const ot1Rate = round2((dailyRate / r.hoursPerDay) * r.ot1Multiplier);
  const ot1Pay = round2(ot1Rate * d.ot1Hours);
  const ot2Rate = round2((dailyRate / r.hoursPerDay) * r.ot2Multiplier);
  const ot2Pay = round2(ot2Rate * d.ot2Hours);
  const dayPay = round2(normalPay + poyaPay + extraPoyaPay + sundayPay + mercantilePay + companyHolidayPay + nightShiftPay);
  const epf = round2(dayPay * r.epfEmployeeRate);
  const afterEpf = round2(dayPay - epf);
  // Summed strictly left to right, exactly like the frontend - regrouping
  // floating-point additions can change the last bit and flip a rounding.
  const totalBeforeDeductions = round2(
    afterEpf + leavePay + deepCleaningPay + ot1Pay + ot2Pay + d.incentive + d.allowance + d.arrears + d.bypart
  );
  const totalDeductions = round2(
    d.welfareDeduction + d.advanceDeduction + d.lateDeduction + d.singerDeduction + d.otherDeduction
  );
  const netSalary = round2(
    afterEpf + leavePay + deepCleaningPay + ot1Pay + ot2Pay + d.incentive + d.allowance + d.arrears + d.bypart -
      d.welfareDeduction - d.advanceDeduction - d.lateDeduction - d.singerDeduction - d.otherDeduction
  );
  return {
    normalPay,
    poyaRate,
    poyaPay,
    extraPoyaRate,
    extraPoyaPay,
    sundayRate,
    sundayPay,
    leaveRate,
    leavePay,
    mercantileRate,
    mercantilePay,
    companyHolidayRate,
    companyHolidayPay,
    deepCleaningRate,
    deepCleaningPay,
    nightShiftRate,
    nightShiftPay,
    ot1Rate,
    ot1Pay,
    ot2Rate,
    ot2Pay,
    dayPay,
    epf,
    afterEpf,
    epfEmployer: round2(dayPay * r.epfEmployerRate),
    etfEmployer: round2(dayPay * r.etfEmployerRate),
    totalBeforeDeductions,
    totalDeductions,
    netSalary,
  };
}

export type SalaryCalculation = ReturnType<typeof calculateSalary>;

/** Every amount the client must send back in `calculation`, in breakdown order. */
export const SALARY_CALCULATION_KEYS = Object.keys(
  calculateSalary(1, DEFAULT_SALARY_RULES, Object.fromEntries(
    [...SALARY_DAY_FIELDS, ...SALARY_HOUR_FIELDS, ...SALARY_AMOUNT_FIELDS].map((k) => [k, 0])
  ) as SalaryInput)
) as (keyof SalaryCalculation)[];

/** Half a cent - amounts are rounded to cents, so anything bigger is a real difference. */
const TOLERANCE = 0.005;

/** Fields where the client's amounts differ from the server's, as "field (sent X, expected Y)". */
export function diffCalculation(sent: Record<string, number>, expected: SalaryCalculation): string[] {
  return SALARY_CALCULATION_KEYS.filter((k) => !(Math.abs(sent[k] - expected[k]) < TOLERANCE)).map(
    (k) => `${k} (sent ${sent[k]}, expected ${expected[k]})`
  );
}

/** The current month ("YYYY-MM") in Sri Lanka - salaries can't be entered for later months. */
export function currentPeriod(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Colombo", year: "numeric", month: "2-digit" }).formatToParts(now);
  const y = parts.find((p) => p.type === "year")?.value;
  const m = parts.find((p) => p.type === "month")?.value;
  return `${y}-${m}`;
}

/** The month before a "YYYY-MM" period, e.g. "2026-01" -> "2025-12". */
export function previousPeriod(period: string): string {
  const [y, m] = period.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}
