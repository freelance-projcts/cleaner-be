import { NextResponse } from "next/server";
import { requirePermission, apiErrorResponse } from "@/lib/api-auth";
import { PERMISSIONS } from "@/lib/permissions";
import { getSalaryRules } from "@/lib/salary";
import { getEmployeeTypes } from "@/lib/employees";
import { SALARY_RULES_CONFIG_KEY } from "@/lib/salary-calc";
import { EMPLOYEE_TYPES_CONFIG_KEY } from "@/lib/employee-types";

/**
 * The current salary settings from System Configs - what the salary form uses
 * for new and draft salaries: SALARY_RULES and every employee type with its
 * basicSalary. Served here so salary users don't need the system_configs.*
 * permissions. `problems` lists anything that would make the backend refuse a
 * save (missing/invalid configs, employee types without a basic salary).
 */
export async function GET() {
  try {
    await requirePermission(PERMISSIONS.SALARIES_VIEW);
    const [rules, employeeTypes] = await Promise.all([getSalaryRules(), getEmployeeTypes()]);

    const problems: string[] = [];
    if (!rules) problems.push(`The ${SALARY_RULES_CONFIG_KEY} system config is missing or invalid.`);
    if (employeeTypes.length === 0) problems.push(`The ${EMPLOYEE_TYPES_CONFIG_KEY} system config is missing, empty or invalid.`);
    const unpriced = employeeTypes.filter((t) => t.basicSalary === null).map((t) => t.name);
    if (unpriced.length) problems.push(`No basic salary in ${EMPLOYEE_TYPES_CONFIG_KEY} for: ${unpriced.join(", ")}.`);

    return NextResponse.json({ rules, employeeTypes, problems });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
