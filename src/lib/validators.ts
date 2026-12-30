import { z } from "zod";
import { SALARY_CALCULATION_KEYS, SALARY_RULES_CONFIG_KEY, validateSalaryRules } from "./salary-calc";
import { EMPLOYEE_TYPES_CONFIG_KEY, validateEmployeeTypes } from "./employee-types";

export { EMPLOYEE_TYPES_CONFIG_KEY };

export const genders = ["MALE", "FEMALE", "OTHER"] as const;
export const configValueTypes = ["STRING", "NUMBER", "BOOLEAN", "JSON"] as const;

/**
 * Normalize a query-string enum filter (e.g. "Male", "female") against a list
 * of allowed values (stored upper-cased). Returns { value: undefined,
 * invalid: false } when the param wasn't given, and { value: undefined,
 * invalid: true } when it was given but matches nothing - callers treat that
 * as "no results" instead of passing the raw string into a Prisma enum
 * filter, which throws.
 */
export function normalizeEnumParam<T extends string>(
  value: string | null,
  allowed: readonly T[]
): { value: T | undefined; invalid: boolean } {
  if (!value) return { value: undefined, invalid: false };
  const normalized = value.trim().toUpperCase().replace(/[\s-]+/g, "_");
  const match = allowed.find((a) => a === normalized);
  return match ? { value: match, invalid: false } : { value: undefined, invalid: true };
}

/** Parse a "true"/"false" query param; undefined when absent or anything else. */
export function parseBooleanParam(value: string | null): boolean | undefined {
  if (value === "true") return true;
  if (value === "false") return false;
  return undefined;
}

const MOBILE_REGEX = /^[0-9+\-\s]{7,15}$/;

/**
 * "" / null -> null (clears the column), undefined stays undefined (key was
 * absent - leave the column untouched on update). Zod still runs a field's
 * transform for an absent key, so collapsing undefined to null here would
 * silently wipe the column on every PATCH that doesn't resend it.
 */
function emptyToNull(v: string | null | undefined): string | null | undefined {
  if (v === undefined) return undefined;
  return v ? v : null;
}

/** Optional mobile/contact number: "" or null clears it, anything else must look like a phone number. */
const optionalPhone = z
  .string()
  .trim()
  .regex(MOBILE_REGEX, "Enter a valid mobile number")
  .optional()
  .nullable()
  .or(z.literal(""))
  .transform(emptyToNull);

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform(emptyToNull);

const password = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(100)
  .regex(/[A-Za-z]/, "Password must contain a letter")
  .regex(/[0-9]/, "Password must contain a number");

// ---------------------------------------------------------------- auth / profile

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  password: z.string().min(1, "Password is required"),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Current password is required"),
    newPassword: password,
    confirmPassword: z.string().min(1, "Please confirm the new password"),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export const profileUpdateSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  mobileNumber: optionalPhone,
});

// ---------------------------------------------------------------- users

export const userCreateSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(100),
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  mobileNumber: optionalPhone,
  password,
  roleId: z.string().min(1, "Role is required"),
  isActive: z.boolean().optional(),
});

export const userUpdateSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(100).optional(),
  email: z.string().trim().toLowerCase().email("Enter a valid email").optional(),
  mobileNumber: optionalPhone,
  roleId: z.string().min(1).optional(),
  isActive: z.boolean().optional(),
});

export const userResetPasswordSchema = z.object({
  newPassword: password,
});

// ---------------------------------------------------------------- roles & permissions

export const roleCreateSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z][A-Z0-9_]{1,49}$/, "Code must be 2-50 characters: letters, digits and underscores, starting with a letter"),
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(100),
  description: optionalText(500),
  permissionKeys: z.array(z.string().min(1)).max(500).optional(),
});

export const roleUpdateSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(100).optional(),
  description: optionalText(500),
});

/** PUT /api/roles/:id/permissions - replace the role's whole permission set. */
export const rolePermissionsSetSchema = z.object({
  permissionKeys: z.array(z.string().min(1)).max(500),
});

/** PATCH /api/roles/:id/permissions - grant and/or revoke individual permissions. */
export const rolePermissionsChangeSchema = z
  .object({
    grant: z.array(z.string().min(1)).max(500).optional().default([]),
    revoke: z.array(z.string().min(1)).max(500).optional().default([]),
  })
  .refine((data) => data.grant.length + data.revoke.length > 0, {
    message: "Provide at least one permission to grant or revoke",
  })
  .refine((data) => !data.grant.some((key) => data.revoke.includes(key)), {
    message: "A permission cannot be granted and revoked in the same request",
    path: ["revoke"],
  });

// ---------------------------------------------------------------- branches

export const branchCreateSchema = z.object({
  name: z.string().trim().min(1, "Branch name is required").max(100),
  address: z.string().trim().min(1, "Address is required").max(300),
  city: z.string().trim().min(1, "City is required").max(100),
  contactNumber: optionalPhone,
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Enter a valid email")
    .optional()
    .nullable()
    .or(z.literal(""))
    .transform(emptyToNull),
});

export const branchUpdateSchema = branchCreateSchema.partial();

// ---------------------------------------------------------------- employees

/**
 * Sri Lankan NIC: old format is 9 digits + V/X (e.g. 851234567V), new format
 * is 12 digits (e.g. 198512345678). Stored upper-cased.
 */
export const NIC_REGEX = /^(\d{9}[VX]|\d{12})$/;

/** Accepts "YYYY-MM-DD" (or a full ISO timestamp) and stores the calendar date. */
const appointDate = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}(T.*)?$/, "Appoint date must be a date in YYYY-MM-DD format")
  .transform((v) => new Date(`${v.slice(0, 10)}T00:00:00.000Z`))
  .refine((d) => !Number.isNaN(d.getTime()), "Appoint date is not a valid date");

export const employeeCreateSchema = z.object({
  epfNo: z.string().trim().min(1, "EPF No is required").max(30),
  serviceNo: z.string().trim().min(1, "Service No is required").max(30),
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(150),
  nic: z.string().trim().toUpperCase().regex(NIC_REGEX, "Enter a valid NIC (e.g. 851234567V or 198512345678)"),
  appointDate,
  address: optionalText(300),
  mobileNumber: optionalPhone,
  gender: z.enum(genders),
  /** An EMPLOYEE_TYPES code (or name) - checked and stored as the code in the route. "" / null clears it. */
  employeeType: optionalText(100),
  branchId: z.string().min(1, "Branch is required"),
});

export const employeeUpdateSchema = employeeCreateSchema.partial();

// ---------------------------------------------------------------- system config

export const CONFIG_KEY_REGEX = /^[A-Z][A-Z0-9_]{1,99}$/;

/** Checks a config value can be read back as its declared type - returns an error message, or null when valid. */
export function validateConfigValue(valueType: (typeof configValueTypes)[number], value: string): string | null {
  switch (valueType) {
    case "NUMBER":
      return value.trim() !== "" && Number.isFinite(Number(value)) ? null : "Value must be a number";
    case "BOOLEAN":
      return value === "true" || value === "false" ? null : 'Value must be "true" or "false"';
    case "JSON":
      try {
        JSON.parse(value);
        return null;
      } catch {
        return "Value must be valid JSON";
      }
    default:
      return null;
  }
}

/** JSON configs that business logic reads by key, and the check each value must pass. */
const KNOWN_JSON_CONFIGS: Record<string, (value: unknown) => string | null> = {
  [EMPLOYEE_TYPES_CONFIG_KEY]: validateEmployeeTypes,
  [SALARY_RULES_CONFIG_KEY]: validateSalaryRules,
};

/**
 * Extra rules for configs that business logic reads by key, on top of the
 * type check above. Returns an error message, or null when valid.
 */
export function validateKnownConfig(
  key: string,
  valueType: (typeof configValueTypes)[number],
  value: string
): string | null {
  const check = KNOWN_JSON_CONFIGS[key];
  if (!check) return null;
  if (valueType !== "JSON") return `${key} must have the JSON value type`;
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return "Value must be valid JSON";
  }
  return check(parsed);
}

/** Values may be sent as JSON strings, numbers or booleans - they're always stored as text. */
const configValue = z
  .union([z.string(), z.number(), z.boolean()])
  .transform((v) => (typeof v === "string" ? v : String(v)))
  .pipe(z.string().max(5000, "Value must be at most 5000 characters"));

export const systemConfigCreateSchema = z
  .object({
    key: z
      .string()
      .trim()
      .toUpperCase()
      .regex(CONFIG_KEY_REGEX, "Key must be 2-100 characters: letters, digits and underscores, starting with a letter"),
    displayName: z.string().trim().min(1, "Display name is required").max(150),
    value: configValue,
    valueType: z.enum(configValueTypes).optional().default("STRING"),
    description: optionalText(500),
  })
  .superRefine((data, ctx) => {
    const error = validateConfigValue(data.valueType, data.value) ?? validateKnownConfig(data.key, data.valueType, data.value);
    if (error) ctx.addIssue({ code: "custom", message: error, path: ["value"] });
  });

/** The key is immutable (code refers to it); the type/value pair is re-validated in the route against the stored row. */
export const systemConfigUpdateSchema = z.object({
  displayName: z.string().trim().min(1, "Display name is required").max(150).optional(),
  value: configValue.optional(),
  valueType: z.enum(configValueTypes).optional(),
  description: optionalText(500),
});

// ---------------------------------------------------------------- salaries

export const salaryStatuses = ["DRAFT", "COMPLETED"] as const;

/** "YYYY-MM" with a real month. */
export const PERIOD_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Has at most `places` decimal places (tolerant of binary float noise, e.g. 0.1 + 0.2). */
const hasDecimals = (v: number, places: number) => {
  const f = 10 ** places;
  return Math.abs(Math.round(v * f) - v * f) < 1e-6;
};

/** Whole days, 0..max - the same limits as the salary form. */
const days = (label: string, max: number) =>
  z
    .number({ error: `${label} must be a number` })
    .int(`${label} must be a whole number`)
    .min(0, `${label} can't be negative`)
    .max(max, `${label} can't be more than ${max}`);

/** OT hours, 0..300 in steps of 0.1. */
const hours = (label: string) =>
  z
    .number({ error: `${label} must be a number` })
    .min(0, `${label} can't be negative`)
    .max(300, `${label} can't be more than 300`)
    .refine((v) => hasDecimals(v, 1), `${label} can have at most 1 decimal place`);

/** Rupee amounts, 0..10,000,000 with cents. */
const amount = (label: string) =>
  z
    .number({ error: `${label} must be a number` })
    .min(0, `${label} can't be negative`)
    .max(10_000_000, `${label} can't be more than 10,000,000`)
    .refine((v) => hasDecimals(v, 2), `${label} can have at most 2 decimal places`);

/**
 * PUT /api/salaries/:employeeId/:period. The client sends the inputs, the daily
 * rate it used and its full calculation; the route recomputes everything and
 * only saves when every amount matches.
 */
export const salarySaveSchema = z.object({
  status: z.enum(salaryStatuses),
  dailyRate: z.number({ error: "dailyRate must be a number" }).positive("dailyRate must be greater than 0"),
  workedDays: days("Worked days", 31),
  poyaDays: days("Worked poya days", 5),
  extraPoyaDays: days("Poya day allowance", 5),
  sundayDays: days("Worked Sundays", 5),
  leaveDays: days("Worked leave days", 31),
  mercantileDays: days("Worked mercantile holidays", 10),
  companyHolidayDays: days("Company holidays", 31),
  deepCleaningDays: days("Deep cleaning days", 31),
  nightShiftDays: days("Night shift days", 31),
  ot1Hours: hours("OT1 hours"),
  ot2Hours: hours("OT2 hours"),
  incentive: amount("Incentive"),
  allowance: amount("Allowance"),
  arrears: amount("Arrears"),
  bypart: amount("Boi pass"),
  welfareDeduction: amount("Welfare deduction"),
  advanceDeduction: amount("Advance deduction"),
  /** Optional so clients that don't send it yet keep working (0 = no late deduction). */
  lateDeduction: amount("Late deduction").optional().default(0),
  singerDeduction: amount("Singer deduction"),
  /** Optional so clients that don't send it yet keep working (0 = no other deduction). */
  otherDeduction: amount("Other deduction").optional().default(0),
  calculation: z.object(
    Object.fromEntries(
      SALARY_CALCULATION_KEYS.map((k) => [k, z.number({ error: `calculation.${k} must be a number` }).finite()])
    ) as Record<(typeof SALARY_CALCULATION_KEYS)[number], z.ZodNumber>,
    { error: "calculation is required - send the amounts shown in the form" }
  ),
});

export type SalarySaveInput = z.infer<typeof salarySaveSchema>;
