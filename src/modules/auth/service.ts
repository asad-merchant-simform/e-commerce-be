import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { prisma } from "../../lib/prisma.js";
import { AppError } from "../../lib/errors.js";
import { env } from "../../config/env.js";

export type AuthUser = { userId: number; userName: string; firstName: string; lastName: string; email: string };

const toAuthUser = (u: { id: number; userName: string; firstName: string; lastName: string; email: string }): AuthUser => ({
  userId: u.id,
  userName: u.userName,
  firstName: u.firstName,
  lastName: u.lastName,
  email: u.email,
});

// Compared against when the email is unknown so response time doesn't reveal existence.
const DUMMY_HASH = bcrypt.hashSync("dummy-password", 10);

export async function login(email: string, password: string): Promise<{ token: string; user: AuthUser }> {
  const user = await prisma.user.findUnique({ where: { email } });
  const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok) throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password");
  const token = jwt.sign({ sub: String(user.id) }, env.JWT_SECRET, { expiresIn: "7d" });
  return { token, user: toAuthUser(user) };
}

export async function getUser(userId: number): Promise<AuthUser | null> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  return user ? toAuthUser(user) : null;
}
