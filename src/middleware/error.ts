import type { ErrorRequestHandler, RequestHandler } from "express";
import { AppError } from "../lib/errors.js";

export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(new AppError(404, "NOT_FOUND", "Route not found"));
};

// body-parser errors carry the raw request text in `body`; never log or echo it (it can contain card data).
function bodyParserError(err: unknown): AppError | null {
  const type = (err as { type?: string } | null)?.type;
  if (type === "entity.parse.failed") return new AppError(400, "INVALID_JSON", "Request body is not valid JSON");
  if (type === "entity.too.large") return new AppError(413, "PAYLOAD_TOO_LARGE", "Request body is too large");
  return null;
}

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  const known = err instanceof AppError ? err : bodyParserError(err);
  if (known) {
    res.status(known.status).json({ error: { code: known.code, message: known.message } });
    return;
  }
  if (process.env.NODE_ENV !== "test") {
    const e = err as Error;
    console.error(e?.name, e?.message, e?.stack);
  }
  res.status(500).json({ error: { code: "INTERNAL_ERROR", message: "Something went wrong" } });
};
