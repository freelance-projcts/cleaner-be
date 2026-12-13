-- Data migration: employee types become {code, name, basicSalary} objects in
-- the EMPLOYEE_TYPES system config, merging in each type's daily rate from
-- DAILY_SALARY_RATES (which is then removed). Employees and salaries switch
-- from storing the type's name to its code.
--
-- Code rule (same as codeFromName in src/lib/employee-types.ts):
--   upper-case, runs of other characters -> "_", trim "_", prefix "T_" if it
--   doesn't start with a letter. "Senior Cleaner" -> "SENIOR_CLEANER".
-- No-op on a fresh database (no configs, no rows).

CREATE FUNCTION pg_temp.employee_type_code(name TEXT) RETURNS TEXT AS $$
  SELECT CASE WHEN c ~ '^[A-Z]' THEN c ELSE 'T_' || c END
  FROM (SELECT regexp_replace(regexp_replace(upper(trim(name)), '[^A-Z0-9]+', '_', 'g'), '^_+|_+$', '', 'g') AS c) s
$$ LANGUAGE SQL IMMUTABLE;

-- 1. ["Cleaner", ...] -> [{"code": "CLEANER", "name": "Cleaner", "basicSalary": <rate or null>}, ...]
UPDATE "system_configs" AS t
SET "value" = (
      SELECT COALESCE(
        jsonb_agg(
          jsonb_build_object(
            'code', pg_temp.employee_type_code(e.name),
            'name', trim(e.name),
            'basicSalary', (SELECT r."value"::jsonb -> e.name FROM "system_configs" r WHERE r."key" = 'DAILY_SALARY_RATES')
          ) ORDER BY e.ord
        ),
        '[]'::jsonb
      )::text
      FROM jsonb_array_elements_text(t."value"::jsonb) WITH ORDINALITY AS e(name, ord)
    ),
    "description" = 'Every employee type with its daily basic salary (Rs.). code is stored on employees and salaries - never change a code in use; name can be renamed freely. basicSalary null = not set yet (salaries can''t be saved for that type).',
    "updatedAt" = CURRENT_TIMESTAMP
WHERE t."key" = 'EMPLOYEE_TYPES'
  AND jsonb_typeof(t."value"::jsonb) = 'array'
  AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(t."value"::jsonb) x WHERE jsonb_typeof(x) <> 'string');

-- A missing rate comes through as JSON null via "->" only when the key exists;
-- make absent keys explicit nulls too.
UPDATE "system_configs"
SET "value" = (
  SELECT jsonb_agg(CASE WHEN x ? 'basicSalary' THEN x ELSE x || '{"basicSalary": null}'::jsonb END ORDER BY ord)::text
  FROM jsonb_array_elements("value"::jsonb) WITH ORDINALITY AS a(x, ord)
)
WHERE "key" = 'EMPLOYEE_TYPES' AND jsonb_typeof("value"::jsonb) = 'array' AND jsonb_array_length("value"::jsonb) > 0;

-- 2. Employees and salaries store the code.
UPDATE "employees" SET "employeeType" = pg_temp.employee_type_code("employeeType")
WHERE "employeeType" IS NOT NULL AND "employeeType" !~ '^[A-Z][A-Z0-9_]*$';

UPDATE "salaries" SET "employeeType" = pg_temp.employee_type_code("employeeType")
WHERE "employeeType" !~ '^[A-Z][A-Z0-9_]*$';

-- 3. The rates now live in EMPLOYEE_TYPES.
DELETE FROM "system_configs" WHERE "key" = 'DAILY_SALARY_RATES';
