import { z } from "zod";
import { isCountryCode } from "../countries/data.js";

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export type LoginInput = z.infer<typeof loginSchema>;

const PHONE_E164 = /^\+[1-9]\d{6,14}$/;
const todayUtc = () => new Date().toISOString().slice(0, 10);

const dateOfBirth = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "must be YYYY-MM-DD")
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }, "not a real date")
  .refine((s) => s >= "1900-01-01", "must be on or after 1900-01-01")
  .refine((s) => s <= todayUtc(), "must not be in the future");

const name = z.string().trim().min(1).max(100);

// Unknown keys are stripped, so email/password/userName can never be changed here. `null` clears an optional field.
export const updateProfileSchema = z
  .object({
    firstName: name.optional(),
    lastName: name.optional(),
    phone: z.string().regex(PHONE_E164, "must be in international format, e.g. +919876543210").nullable().optional(),
    dateOfBirth: dateOfBirth.nullable().optional(),
    country: z.string().refine(isCountryCode, "unknown country code").nullable().optional(),
  })
  .refine((o) => Object.values(o).some((v) => v !== undefined), "at least one field is required");

export const avatarSchema = z.object({ image: z.string().min(1) });

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
