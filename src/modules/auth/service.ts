import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { prisma } from "../../lib/prisma.js";
import { AppError } from "../../lib/errors.js";
import { env } from "../../config/env.js";

export type AuthUser = { userId: number; userName: string; email: string };

// Compared against when the email is unknown so response time doesn't reveal existence.
const DUMMY_HASH = bcrypt.hashSync("dummy-password", 10);

export async function login(email: string, password: string): Promise<{ token: string; user: AuthUser }> {
  const user = await prisma.user.findUnique({ where: { email } });
  const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok) throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password");
  const token = jwt.sign({ sub: String(user.id) }, env.JWT_SECRET, { expiresIn: "7d" });
  return { token, user: { userId: user.id, userName: user.userName, email: user.email } };
}

export async function getUser(userId: number): Promise<AuthUser | null> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  return user ? { userId: user.id, userName: user.userName, email: user.email } : null;
}
