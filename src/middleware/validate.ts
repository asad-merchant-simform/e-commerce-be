import type { RequestHandler } from "express";
import type { ZodSchema } from "zod";
import { AppError } from "../lib/errors.js";

export function validate(schema: ZodSchema, source: "body" | "query" | "params"): RequestHandler {
  return (req, _res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      const msg = result.error.issues.map((i) => `${i.path.join(".") || source}: ${i.message}`).join("; ");
      return next(new AppError(400, "VALIDATION_ERROR", msg));
    }
    // Express 4 allows reassigning these; keep parsed/coerced values.
    (req as unknown as Record<string, unknown>)[source] = result.data;
    next();
  };
}
