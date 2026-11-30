import type { CookieOptions } from "express";
import { asyncHandler } from "../../lib/asyncHandler.js";
import { AppError } from "../../lib/errors.js";
import { env } from "../../config/env.js";
import * as service from "./service.js";
import * as profile from "./profile.service.js";
import type { LoginInput, UpdateProfileInput } from "./schema.js";

const cookieOptions = (): CookieOptions => ({
  httpOnly: true,
  sameSite: "lax",
  secure: env.NODE_ENV === "production",
  path: "/",
});

export const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body as LoginInput;
  const { token, user } = await service.login(email, password);
  res.cookie("token", token, { ...cookieOptions(), maxAge: 7 * 24 * 60 * 60 * 1000 });
  res.json(user);
});

export const logout = asyncHandler(async (_req, res) => {
  res.clearCookie("token", cookieOptions());
  res.json({ ok: true });
});

export const me = asyncHandler(async (req, res) => {
  const user = await service.getUser(req.userId!);
  if (!user) throw new AppError(401, "UNAUTHENTICATED", "Authentication required");
  res.json(user);
});

export const updateMe = asyncHandler(async (req, res) => {
  res.json(await profile.updateProfile(req.userId!, req.body as UpdateProfileInput));
});

export const putAvatar = asyncHandler(async (req, res) => {
  res.json(await profile.setAvatar(req.userId!, (req.body as { image: string }).image));
});

export const deleteAvatar = asyncHandler(async (req, res) => {
  res.json(await profile.removeAvatar(req.userId!));
});

export const getAvatar = asyncHandler(async (req, res) => {
  const { mime, data } = await profile.getAvatar(req.userId!);
  res.set({
    "Content-Type": mime,
    "Cache-Control": "private, no-cache",
    // helmet defaults to same-origin; the FE runs on another origin and loads this as an <img>.
    "Cross-Origin-Resource-Policy": "cross-origin",
  });
  res.send(data);
});
