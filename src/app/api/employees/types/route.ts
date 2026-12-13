import { NextResponse } from "next/server";
import { requirePermission, apiErrorResponse } from "@/lib/api-auth";
import { PERMISSIONS } from "@/lib/permissions";
import { getEmployeeTypes } from "@/lib/employees";

/**
 * The employee types for the employee form's dropdown, from the EMPLOYEE_TYPES
 * system config: `code` is what employees store, `name` is for display. Served
 * here (not via /api/system-configs) so users who manage employees don't also
 * need the system config permissions. Pay rates are left out - see
 * /api/salaries/settings for those.
 */
export async function GET() {
  try {
    await requirePermission(PERMISSIONS.EMPLOYEES_VIEW);
    const types = await getEmployeeTypes();
    return NextResponse.json({ types: types.map(({ code, name }) => ({ code, name })) });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
