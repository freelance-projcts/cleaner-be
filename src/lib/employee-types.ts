/*
 * Employee types (pure - no database access).
 *
 * The EMPLOYEE_TYPES system config is the single source of truth for every
 * employee type and its basic salary:
 *
 *   [
 *     { "code": "CLEANER",    "name": "Cleaner",    "basicSalary": 2000 },
 *     { "code": "SUPERVISOR", "name": "Supervisor", "basicSalary": null }
 *   ]
 *
 *  - code:        stable key stored on employees and salaries. Never reuse or
 *                 change one that's in use (the API refuses to drop it).
 *  - name:        display name - safe to rename at any time.
 *  - basicSalary: daily basic salary (Rs.) used by salary calculation, or
 *                 null while not decided yet (the type can be assigned to
 *                 employees, but their salaries can't be saved).
 */

export const EMPLOYEE_TYPES_CONFIG_KEY = "EMPLOYEE_TYPES";

export const EMPLOYEE_TYPE_CODE_REGEX = /^[A-Z][A-Z0-9_]{0,49}$/;

export type EmployeeTypeDef = {
  code: string;
  name: string;
  /** Daily basic salary (Rs.), or null when not set yet. */
  basicSalary: number | null;
};

/** "Senior Cleaner (Night)" -> "SENIOR_CLEANER_NIGHT" - the same rule the data migration used. */
export function codeFromName(name: string): string {
  const code = name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return /^[A-Z]/.test(code) ? code : `T_${code}`;
}

/** Validate an EMPLOYEE_TYPES value - returns an error message, or null when valid. */
export function validateEmployeeTypes(value: unknown): string | null {
  const example = '[{"code": "CLEANER", "name": "Cleaner", "basicSalary": 2000}]';
  if (!Array.isArray(value)) return `Value must be a JSON list of employee types, e.g. ${example}`;
  const codes = new Set<string>();
  const names = new Set<string>();
  for (const [i, item] of value.entries()) {
    const at = `Employee type ${i + 1}`;
    if (!item || typeof item !== "object" || Array.isArray(item)) return `${at} must be an object like ${example}`;
    const { code, name, basicSalary, ...rest } = item as Record<string, unknown>;
    const extra = Object.keys(rest);
    if (extra.length) return `${at}: unknown keys ${extra.join(", ")} (allowed: code, name, basicSalary)`;
    if (typeof code !== "string" || !EMPLOYEE_TYPE_CODE_REGEX.test(code)) {
      return `${at}: code must be 1-50 capitals, digits or underscores, starting with a letter (e.g. CLEANER)`;
    }
    if (typeof name !== "string" || !name.trim()) return `${at} (${code}): name is required`;
    if (name.trim().length > 100) return `${at} (${code}): name must be at most 100 characters`;
    if (basicSalary !== null && basicSalary !== undefined) {
      if (typeof basicSalary !== "number" || !Number.isFinite(basicSalary) || basicSalary <= 0) {
        return `${at} (${code}): basicSalary must be a number greater than 0, or null if not set yet`;
      }
      if (Math.round(basicSalary * 100) !== basicSalary * 100) {
        return `${at} (${code}): basicSalary can have at most 2 decimal places`;
      }
    }
    if (codes.has(code)) return `Code ${code} is used more than once`;
    if (names.has(name.trim().toLowerCase())) return `Name "${name.trim()}" is used more than once`;
    codes.add(code);
    names.add(name.trim().toLowerCase());
  }
  return null;
}

/** Parse a valid EMPLOYEE_TYPES value into clean definitions (trimmed names, missing basicSalary -> null). */
export function normalizeEmployeeTypes(value: unknown): EmployeeTypeDef[] {
  if (validateEmployeeTypes(value) !== null) return [];
  return (value as Record<string, unknown>[]).map((t) => ({
    code: t.code as string,
    name: (t.name as string).trim(),
    basicSalary: typeof t.basicSalary === "number" ? t.basicSalary : null,
  }));
}
