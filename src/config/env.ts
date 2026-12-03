import dotenv from "dotenv";
import { z } from "zod";

// Never load .env under test: tests must only use .env.test (they truncate tables).
if (process.env.NODE_ENV !== "test") dotenv.config();

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(16),
  CLIENT_ORIGIN: z.string().min(1),
  /** Origin of the admin dashboard; allowed by CORS alongside CLIENT_ORIGIN. */
  ADMIN_ORIGIN: z.string().min(1).optional(),
  TAX_RATE: z.coerce.number().min(0).max(100).default(0),
  PORT: z.coerce.number().int().positive().default(3000),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  SEED_USER_EMAIL: z.string().email().optional(),
  SEED_USER_PASSWORD: z.string().min(1).optional(),
  SEED_USER_FIRST_NAME: z.string().min(1).optional(),
  SEED_USER_LAST_NAME: z.string().min(1).optional(),
});

export type Env = z.infer<typeof schema>;
export const env: Env = schema.parse(process.env);
