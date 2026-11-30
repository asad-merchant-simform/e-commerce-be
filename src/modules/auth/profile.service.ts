import { prisma } from "../../lib/prisma.js";
import { AppError } from "../../lib/errors.js";
import { toAuthUser, type AuthUser } from "./service.js";
import { parseAvatar } from "./avatar.js";
import type { UpdateProfileInput } from "./schema.js";

export async function updateProfile(userId: number, input: UpdateProfileInput): Promise<AuthUser> {
  const { dateOfBirth, ...rest } = input;
  const user = await prisma.user.update({
    where: { id: userId },
    data: {
      ...rest,
      ...(dateOfBirth !== undefined && { dateOfBirth: dateOfBirth === null ? null : new Date(`${dateOfBirth}T00:00:00Z`) }),
    },
    omit: { avatarBase64: true },
  });
  return toAuthUser(user);
}

export async function setAvatar(userId: number, image: string): Promise<AuthUser> {
  const { mime, base64 } = parseAvatar(image);
  const user = await prisma.user.update({
    where: { id: userId },
    data: { avatarBase64: base64, avatarMime: mime },
    omit: { avatarBase64: true },
  });
  return toAuthUser(user);
}

export async function removeAvatar(userId: number): Promise<AuthUser> {
  const user = await prisma.user.update({
    where: { id: userId },
    data: { avatarBase64: null, avatarMime: null },
    omit: { avatarBase64: true },
  });
  return toAuthUser(user);
}

export async function getAvatar(userId: number): Promise<{ mime: string; data: Buffer }> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { avatarBase64: true, avatarMime: true } });
  if (!user?.avatarBase64 || !user.avatarMime) throw new AppError(404, "AVATAR_NOT_FOUND", "No avatar set");
  return { mime: user.avatarMime, data: Buffer.from(user.avatarBase64, "base64") };
}
