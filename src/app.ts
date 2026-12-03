import express from "express";
import helmet from "helmet";
import cors from "cors";
import cookieParser from "cookie-parser";
import morgan from "morgan";
import { env } from "./config/env.js";
import { createApiRouter, type AppOptions } from "./routes.js";
import { errorHandler, notFoundHandler } from "./middleware/error.js";

export function createApp(opts: AppOptions = {}): express.Express {
  const app = express();
  app.use(helmet());
  app.use(cors({ origin: env.ADMIN_ORIGIN ? [env.CLIENT_ORIGIN, env.ADMIN_ORIGIN] : env.CLIENT_ORIGIN, credentials: true }));
  // Avatar uploads are base64 JSON (<= 1 MB image); only this route gets the larger body limit.
  app.use("/api/auth/me/avatar", express.json({ limit: "1500kb" }));
  app.use(express.json());
  app.use(cookieParser());
  if (env.NODE_ENV !== "test") app.use(morgan("tiny"));
  app.use("/api", createApiRouter(opts));
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
