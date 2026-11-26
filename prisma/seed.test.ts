import { describe, it, expect, beforeEach, afterAll } from "vitest";
import bcrypt from "bcryptjs";
import { prisma } from "../src/lib/prisma.js";
import { resetDb } from "../src/test/db.js";
import { seedUser } from "./seed.js";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

describe("seedUser", () => {
  it("is idempotent: twice with same email -> one row", async () => {
    await seedUser(prisma, "a@b.com", "pw12345");
    await seedUser(prisma, "a@b.com", "pw12345");
    expect(await prisma.user.count()).toBe(1);
  });

  it("stores a bcrypt hash, not the password", async () => {
    const u = await seedUser(prisma, "a@b.com", "pw12345");
    expect(u.passwordHash).not.toBe("pw12345");
    expect(await bcrypt.compare("pw12345", u.passwordHash)).toBe(true);
    expect(u.userName).toBe("a");
  });
});
