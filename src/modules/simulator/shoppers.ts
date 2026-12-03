import bcrypt from "bcryptjs";
import { prisma } from "../../lib/prisma.js";
import { SYNTHETIC_EMAIL_DOMAIN } from "./config.js";
import { pick, randInt } from "./util.js";

export type Shopper = { id: number; email: string; firstName: string; lastName: string };

const FIRST = ["Alex", "Priya", "Jonas", "Maria", "Chen", "Sam", "Hannah", "Omar", "Lucas", "Emma", "Noah", "Isabella", "Ava", "Liam", "Mia", "Ethan", "Zoe", "Ravi", "Yuki", "Sofia"];
const LAST = ["Morgan", "Shah", "Weber", "Lopez", "Wei", "Okafor", "Lee", "Haddad", "Rossi", "Clarke", "Kim", "Patel", "Nguyen", "Silva", "Brown", "Khan", "Sato", "Costa", "Meyer", "Novak"];

// Nobody logs in as a shopper, so one throwaway hash is shared instead of hashing hundreds of passwords.
let sharedHash: string | undefined;
const hash = async () => (sharedHash ??= await bcrypt.hash(`sim-${Math.random()}`, 4));

const select = { id: true, email: true, firstName: true, lastName: true } as const;

export function loadShoppers(limit: number): Promise<Shopper[]> {
  return prisma.user.findMany({
    where: { email: { endsWith: `@${SYNTHETIC_EMAIL_DOMAIN}` } },
    orderBy: { id: "asc" },
    take: limit,
    select,
  });
}

/** Signs up `count` new synthetic shoppers (user + empty cart) and returns them. */
export async function createShoppers(count: number): Promise<Shopper[]> {
  if (count <= 0) return [];
  const passwordHash = await hash();
  const stamp = Date.now().toString(36);
  const made: Shopper[] = [];
  for (let i = 0; i < count; i++) {
    const firstName = pick(FIRST);
    const lastName = pick(LAST);
    const email = `shopper-${stamp}-${i}-${randInt(100, 999)}@${SYNTHETIC_EMAIL_DOMAIN}`;
    made.push({ id: 0, email, firstName, lastName });
  }
  await prisma.user.createMany({
    data: made.map((m) => ({ email: m.email, userName: m.email.split("@")[0]!, firstName: m.firstName, lastName: m.lastName, passwordHash })),
  });
  const rows = await prisma.user.findMany({ where: { email: { in: made.map((m) => m.email) } }, select });
  await prisma.cart.createMany({ data: rows.map((r) => ({ userId: r.id })), skipDuplicates: true });
  return rows;
}

export const countShoppers = () => prisma.user.count({ where: { email: { endsWith: `@${SYNTHETIC_EMAIL_DOMAIN}` } } });
