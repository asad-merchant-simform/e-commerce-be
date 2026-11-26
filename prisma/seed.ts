import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";
import type { PrismaClient, User } from "@prisma/client";

export async function seedUser(prisma: PrismaClient, email: string, password: string): Promise<User> {
  const passwordHash = await bcrypt.hash(password, 10);
  return prisma.user.upsert({
    where: { email },
    update: { passwordHash },
    create: { email, passwordHash, userName: email.split("@")[0] },
  });
}

async function main() {
  const email = process.env.SEED_USER_EMAIL;
  const password = process.env.SEED_USER_PASSWORD;
  if (!email || !password) {
    console.error("SEED_USER_EMAIL and SEED_USER_PASSWORD are required");
    process.exit(1);
  }
  const { prisma } = await import("../src/lib/prisma.js");
  const user = await seedUser(prisma, email, password);
  console.log(`Seeded user ${user.email}`);
  await prisma.$disconnect();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
