import { describe, it, expect, beforeEach, afterAll } from "vitest";
import bcrypt from "bcryptjs";
import { prisma } from "../src/lib/prisma.js";
import { resetDb } from "../src/test/db.js";
import { seedUser } from "./seed.js";

const NAMES = { firstName: "Ada", lastName: "Lovelace" };

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

describe("seedUser", () => {
  it("is idempotent: twice with same email -> one row", async () => {
    await seedUser(prisma, "a@b.com", "pw12345", NAMES);
    await seedUser(prisma, "a@b.com", "pw12345", NAMES);
    expect(await prisma.user.count()).toBe(1);
  });

  it("stores a bcrypt hash, not the password", async () => {
    const u = await seedUser(prisma, "a@b.com", "pw12345", NAMES);
    expect(u.passwordHash).not.toBe("pw12345");
    expect(await bcrypt.compare("pw12345", u.passwordHash)).toBe(true);
    expect(u.userName).toBe("a");
  });

  it("stores first and last name, and updates them when re-seeded", async () => {
    const u = await seedUser(prisma, "a@b.com", "pw12345", NAMES);
    expect(u).toMatchObject({ firstName: "Ada", lastName: "Lovelace" });
    const again = await seedUser(prisma, "a@b.com", "pw12345", { firstName: "Grace", lastName: "Hopper" });
    expect(again).toMatchObject({ firstName: "Grace", lastName: "Hopper" });
    expect(await prisma.user.count()).toBe(1);
  });
});
