import type { RequestHandler } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { AppError } from "../lib/errors.js";
import { prisma } from "../lib/prisma.js";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      userId?: number;
    }
  }
}

const unauthenticated = () => new AppError(401, "UNAUTHENTICATED", "Authentication required");

export const requireAuth: RequestHandler = async (req, _res, next) => {
  try {
    const token = req.cookies?.token;
    if (typeof token !== "string" || !token) throw unauthenticated();
    let sub: unknown;
    try {
      sub = (jwt.verify(token, env.JWT_SECRET) as jwt.JwtPayload).sub;
    } catch {
      throw unauthenticated();
    }
    const id = Number(sub);
    if (!Number.isInteger(id)) throw unauthenticated();
    const exists = await prisma.user.findUnique({ where: { id }, select: { id: true } });
    if (!exists) throw unauthenticated();
    req.userId = id;
    next();
  } catch (e) {
    next(e);
  }
};
