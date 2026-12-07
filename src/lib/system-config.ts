import type { ConfigValueType, SystemConfig } from "@prisma/client";
import { prisma } from "./prisma";

/** Convert a stored config value (always text) to its declared type. Falls back to the raw string if it doesn't parse. */
export function parseConfigValue(valueType: ConfigValueType, value: string): unknown {
  switch (valueType) {
    case "NUMBER": {
      const n = Number(value);
      return Number.isFinite(n) ? n : value;
    }
    case "BOOLEAN":
      return value === "true";
    case "JSON":
      try {
        return JSON.parse(value);
      } catch {
        return value;
      }
    default:
      return value;
  }
}

/** API shape of a config row: the stored text plus its value parsed to the declared type. */
export function formatSystemConfig(config: SystemConfig) {
  return { ...config, typedValue: parseConfigValue(config.valueType, config.value) };
}

/*
 * Helpers for business logic to read system-defined variables by key, e.g.
 *
 *   const maxHours = await getConfigNumber("MAX_SHIFT_HOURS", 8);
 *
 * Each takes a fallback used when the key doesn't exist (or isn't the right
 * type), so logic keeps working before an admin has created the variable.
 */

export async function getSystemConfig(key: string): Promise<SystemConfig | null> {
  return prisma.systemConfig.findUnique({ where: { key } });
}

export async function getConfigString(key: string, fallback: string): Promise<string> {
  const config = await getSystemConfig(key);
  return config ? config.value : fallback;
}

export async function getConfigNumber(key: string, fallback: number): Promise<number> {
  const config = await getSystemConfig(key);
  if (!config) return fallback;
  const n = Number(config.value);
  return config.value.trim() !== "" && Number.isFinite(n) ? n : fallback;
}

export async function getConfigBoolean(key: string, fallback: boolean): Promise<boolean> {
  const config = await getSystemConfig(key);
  if (!config) return fallback;
  if (config.value === "true") return true;
  if (config.value === "false") return false;
  return fallback;
}

export async function getConfigJson<T>(key: string, fallback: T): Promise<T> {
  const config = await getSystemConfig(key);
  if (!config) return fallback;
  try {
    return JSON.parse(config.value) as T;
  } catch {
    return fallback;
  }
}
