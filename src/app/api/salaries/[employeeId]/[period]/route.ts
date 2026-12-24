import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePermission, apiErrorResponse, parseBody, ApiError } from "@/lib/api-auth";
import { PERMISSIONS } from "@/lib/permissions";
import { PERIOD_REGEX, salarySaveSchema } from "@/lib/validators";
import { formatSalary, requireCurrentSalarySettings, salarySelect } from "@/lib/salary";
import {
  calculateSalary,
  currentPeriod,
  diffCalculation,
  SALARY_AMOUNT_FIELDS,
  SALARY_DAY_FIELDS,
  SALARY_HOUR_FIELDS,
  validateSalaryRules,
  type SalaryInput,
  type SalaryRules,
} from "@/lib/salary-calc";

type Params = { params: Promise<{ employeeId: string; period: string }> };

function checkPeriod(period: string) {
  if (!PERIOD_REGEX.test(period)) throw new ApiError(400, "period must be a month in YYYY-MM format");
}

/** One employee's salary for one month - 404 when none has been saved. */
export async function GET(_req: NextRequest, { params }: Params) {
  try {
    await requirePermission(PERMISSIONS.SALARIES_VIEW);
    const { employeeId, period } = await params;
    checkPeriod(period);
    const salary = await prisma.salary.findUnique({
      where: { employeeId_period: { employeeId, period } },
      select: salarySelect,
    });
    if (!salary) throw new ApiError(404, "No salary saved for this employee and month");
    return NextResponse.json({ salary: formatSalary(salary) });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

/**
 * Create or update an employee's salary for a month.
 *
 * The client sends the inputs, the daily rate it used and every calculated
 * amount. The salary is saved only if all of it checks out:
 *  - every input is within the salary form's limits,
 *  - dailyRate is the employee type's basicSalary in EMPLOYEE_TYPES (for a
 *    completed salary: the rate it was completed with),
 *  - recalculating with SALARY_RULES gives the same amounts the client sent.
 *
 * status DRAFT can be changed freely; once COMPLETED, only a super admin can
 * change it (including moving it back to DRAFT). A completed salary keeps the
 * rate and rules it was completed with, so a super admin's correction is
 * calculated the same way as the original.
 */
export async function PUT(req: NextRequest, { params }: Params) {
  try {
    const ctx = await requirePermission(PERMISSIONS.SALARIES_SAVE);
    const { employeeId, period } = await params;
    checkPeriod(period);
    if (period > currentPeriod()) throw new ApiError(400, "Salaries can't be saved for a future month");

    const body = await req.json().catch(() => ({}));
    const data = parseBody(salarySaveSchema, body);

    const employee = await prisma.employee.findUnique({
      where: { id: employeeId },
      select: { id: true, employeeType: true },
    });
    if (!employee) throw new ApiError(404, "Employee not found");

    const existing = await prisma.salary.findUnique({
      where: { employeeId_period: { employeeId, period } },
      select: { id: true, status: true, employeeType: true, dailyRate: true, rules: true },
    });
    const wasCompleted = existing?.status === "COMPLETED";
    if (wasCompleted && !ctx.isSuperAdmin) {
      throw new ApiError(403, "This salary is completed - only a super admin can change it");
    }

    // Which rate and rules this salary is calculated with.
    let dailyRate: number;
    let rules: SalaryRules;
    let employeeType: string;
    if (wasCompleted) {
      if (validateSalaryRules(existing.rules) !== null) throw new ApiError(500, "Stored salary rules are invalid");
      dailyRate = existing.dailyRate.toNumber();
      rules = existing.rules as SalaryRules;
      employeeType = existing.employeeType;
    } else {
      ({ dailyRate, rules } = await requireCurrentSalarySettings(employee.employeeType));
      employeeType = employee.employeeType!;
    }

    if (Math.abs(data.dailyRate - dailyRate) >= 0.005) {
      throw new ApiError(
        400,
        `dailyRate (sent ${data.dailyRate}, expected ${dailyRate}) - the daily salary for "${employeeType}" ` +
          (wasCompleted ? "this salary was completed with" : "in System Configs") +
          ` is ${dailyRate}. Reload the page and try again.`
      );
    }

    const input = Object.fromEntries(
      [...SALARY_DAY_FIELDS, ...SALARY_HOUR_FIELDS, ...SALARY_AMOUNT_FIELDS].map((k) => [k, data[k]])
    ) as SalaryInput;
    const expected = calculateSalary(dailyRate, rules, input);

    const mismatches = diffCalculation(data.calculation, expected);
    if (mismatches.length) {
      throw new ApiError(400, `Salary calculation doesn't match the server's: ${mismatches.join("; ")}`);
    }
    if (expected.netSalary < 0) {
      throw new ApiError(400, "Deductions are more than the total earnings - net salary can't be negative");
    }

    const completing = data.status === "COMPLETED";
    const record = {
      status: data.status,
      employeeType,
      dailyRate,
      rules,
      ...input,
      grossPay: expected.dayPay,
      epf: expected.epf,
      totalEarnings: expected.totalBeforeDeductions,
      totalDeductions: expected.totalDeductions,
      netSalary: expected.netSalary,
      epfEmployer: expected.epfEmployer,
      etfEmployer: expected.etfEmployer,
      updatedById: ctx.user.id,
      // Completing stamps who/when; a super admin re-saving a completed salary keeps the original stamp.
      ...(completing
        ? wasCompleted
          ? {}
          : { completedAt: new Date(), completedById: ctx.user.id }
        : { completedAt: null, completedById: null }),
    };

    const salary = await prisma.salary.upsert({
      where: { employeeId_period: { employeeId, period } },
      create: { employeeId, period, ...record },
      update: record,
      select: salarySelect,
    });

    return NextResponse.json({ salary: formatSalary(salary) }, { status: existing ? 200 : 201 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
