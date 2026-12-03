import { Router } from "express";
import rateLimit from "express-rate-limit";
import { validate } from "../../middleware/validate.js";
import { requireAuth } from "../../middleware/auth.js";
import { avatarSchema, loginSchema, updateProfileSchema } from "./schema.js";
import * as controller from "./controller.js";

export const loginLimiter = rateLimit({
  windowMs: 60_000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  // Disabled under test unless a test opts in with ENABLE_LOGIN_LIMIT.
  skip: () => process.env.NODE_ENV === "test" && !process.env.ENABLE_LOGIN_LIMIT,
  handler: (_req, res) => {
    res.status(429).json({ error: { code: "RATE_LIMITED", message: "Too many login attempts, try again later" } });
  },
});

export const authRouter = Router();

authRouter.post("/login", loginLimiter, validate(loginSchema, "body"), controller.login);
authRouter.post("/logout", requireAuth, controller.logout);
authRouter.get("/me", requireAuth, controller.me);
authRouter.patch("/me", requireAuth, validate(updateProfileSchema, "body"), controller.updateMe);
authRouter.get("/me/avatar", requireAuth, controller.getAvatar);
authRouter.put("/me/avatar", requireAuth, validate(avatarSchema, "body"), controller.putAvatar);
authRouter.delete("/me/avatar", requireAuth, controller.deleteAvatar);
