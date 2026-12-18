import { z } from "zod";

export function normalizeUsername(value: string) {
  return value.trim().replace(/^@+/, "").toLowerCase();
}

export const usernameSchema = z
  .string()
  .transform(normalizeUsername)
  .pipe(
    z
      .string()
      .min(3, "Username must be at least 3 characters.")
      .max(24, "Username must be 24 characters or fewer.")
      .regex(/^[a-z0-9_]+$/, "Username can only contain letters, numbers, and underscores."),
  );
