import bcrypt from "bcryptjs";
import type { User } from "@prisma/client";
import jwt from "jsonwebtoken";
import { prisma } from "../../lib/prisma.js";
import { AppError } from "../../lib/errors.js";
import { env } from "../../config/env.js";

export type AuthUser = {
  userId: number;
  userName: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  dateOfBirth: string | null;
  country: string | null;
  hasAvatar: boolean;
};

type UserRow = Omit<User, "avatarBase64">;

// Queries omit avatarBase64 (large); hasAvatar is derived from avatarMime, which is set iff an avatar exists.
export const toAuthUser = (u: UserRow): AuthUser => ({
  userId: u.id,
  userName: u.userName,
  firstName: u.firstName,
  lastName: u.lastName,
  email: u.email,
  phone: u.phone,
  dateOfBirth: u.dateOfBirth ? u.dateOfBirth.toISOString().slice(0, 10) : null,
  country: u.country,
  hasAvatar: u.avatarMime !== null,
});

// Compared against when the email is unknown so response time doesn't reveal existence.
const DUMMY_HASH = bcrypt.hashSync("dummy-password", 10);

export async function login(email: string, password: string): Promise<{ token: string; user: AuthUser }> {
  const user = await prisma.user.findUnique({ where: { email }, omit: { avatarBase64: true } });
  const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok) throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password");
  const token = jwt.sign({ sub: String(user.id) }, env.JWT_SECRET, { expiresIn: "7d" });
  return { token, user: toAuthUser(user) };
}

export async function getUser(userId: number): Promise<AuthUser | null> {
  const user = await prisma.user.findUnique({ where: { id: userId }, omit: { avatarBase64: true } });
  return user ? toAuthUser(user) : null;
}
