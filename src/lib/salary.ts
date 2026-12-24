import { Prisma } from "@prisma/client";
import { getSystemConfig } from "./system-config";
import { ApiError } from "./api-auth";
import { getEmployeeTypes } from "./employees";
import { EMPLOYEE_TYPES_CONFIG_KEY } from "./employee-types";
import { SALARY_RULES_CONFIG_KEY, validateSalaryRules, type SalaryRules } from "./salary-calc";

/** Reading the salary settings from System Configs: SALARY_RULES, and each EMPLOYEE_TYPES entry's basicSalary. */

/** Current SALARY_RULES, or null when missing/invalid. */
export async function getSalaryRules(): Promise<SalaryRules | null> {
  const config = await getSystemConfig(SALARY_RULES_CONFIG_KEY);
  if (!config) return null;
  try {
    const value: unknown = JSON.parse(config.value);
    return validateSalaryRules(value) === null ? (value as SalaryRules) : null;
  } catch {
    return null;
  }
}

/**
 * Current rules + the daily basic salary for an employee type code - throws a
 * 400 naming exactly what's missing, so the user knows which config to fix.
 */
export async function requireCurrentSalarySettings(
  employeeTypeCode: string | null
): Promise<{ rules: SalaryRules; dailyRate: number }> {
  if (!employeeTypeCode) throw new ApiError(400, "This employee has no employee type - set one before adding their salary");
  const [rules, types] = await Promise.all([getSalaryRules(), getEmployeeTypes()]);
  if (!rules) throw new ApiError(400, `The ${SALARY_RULES_CONFIG_KEY} system config is missing or invalid`);
  const type = types.find((t) => t.code === employeeTypeCode);
  if (!type) {
    throw new ApiError(400, `Employee type ${employeeTypeCode} is no longer in the ${EMPLOYEE_TYPES_CONFIG_KEY} system config`);
  }
  if (type.basicSalary === null) {
    throw new ApiError(400, `No basic salary is set for employee type "${type.name}" in ${EMPLOYEE_TYPES_CONFIG_KEY}`);
  }
  return { rules, dailyRate: type.basicSalary };
}

// ---------------------------------------------------------------- API shape

export const salarySelect = {
  id: true,
  employeeId: true,
  period: true,
  status: true,
  employeeType: true,
  dailyRate: true,
  rules: true,
  workedDays: true,
  poyaDays: true,
  extraPoyaDays: true,
  sundayDays: true,
  leaveDays: true,
  mercantileDays: true,
  companyHolidayDays: true,
  deepCleaningDays: true,
  nightShiftDays: true,
  ot1Hours: true,
  ot2Hours: true,
  incentive: true,
  allowance: true,
  arrears: true,
  bypart: true,
  welfareDeduction: true,
  advanceDeduction: true,
  shanthaStoresDeduction: true,
  singerDeduction: true,
  otherDeduction: true,
  grossPay: true,
  epf: true,
  totalEarnings: true,
  totalDeductions: true,
  netSalary: true,
  epfEmployer: true,
  etfEmployer: true,
  completedAt: true,
  createdAt: true,
  updatedAt: true,
  completedBy: { select: { id: true, name: true } },
  updatedBy: { select: { id: true, name: true } },
} satisfies Prisma.SalarySelect;

type SalaryRow = Prisma.SalaryGetPayload<{ select: typeof salarySelect }>;

/** Decimal columns -> plain numbers (they're all cents or tenths, so exact as JS numbers). */
export function formatSalary(row: SalaryRow) {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) out[k] = Prisma.Decimal.isDecimal(v) ? (v as Prisma.Decimal).toNumber() : v;
  return out as {
    [K in keyof SalaryRow]: SalaryRow[K] extends Prisma.Decimal ? number : K extends "rules" ? SalaryRules : SalaryRow[K];
  };
}
