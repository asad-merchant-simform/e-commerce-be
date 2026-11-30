import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";
import type { PrismaClient, User } from "@prisma/client";

export type UserNames = { firstName: string; lastName: string };

export async function seedUser(
  prisma: PrismaClient,
  email: string,
  password: string,
  names: UserNames,
): Promise<User> {
  const passwordHash = await bcrypt.hash(password, 10);
  return prisma.user.upsert({
    where: { email },
    update: { passwordHash, firstName: names.firstName, lastName: names.lastName },
    create: { email, passwordHash, userName: email.split("@")[0], ...names },
  });
}

async function main() {
  const email = process.env.SEED_USER_EMAIL;
  const password = process.env.SEED_USER_PASSWORD;
  const firstName = process.env.SEED_USER_FIRST_NAME?.trim();
  const lastName = process.env.SEED_USER_LAST_NAME?.trim();
  if (!email || !password || !firstName || !lastName) {
    console.error("SEED_USER_EMAIL, SEED_USER_PASSWORD, SEED_USER_FIRST_NAME and SEED_USER_LAST_NAME are required");
    process.exit(1);
  }
  const { prisma } = await import("../src/lib/prisma.js");
  const user = await seedUser(prisma, email, password, { firstName, lastName });
  console.log(`Seeded user ${user.email}`);
  await prisma.$disconnect();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
