import { z } from "zod";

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
    const error = validateConfigValue(data.valueType, data.value);
    if (error) ctx.addIssue({ code: "custom", message: error, path: ["value"] });
  });

/** The key is immutable (code refers to it); the type/value pair is re-validated in the route against the stored row. */
export const systemConfigUpdateSchema = z.object({
  displayName: z.string().trim().min(1, "Display name is required").max(150).optional(),
  value: configValue.optional(),
  valueType: z.enum(configValueTypes).optional(),
  description: optionalText(500),
});
