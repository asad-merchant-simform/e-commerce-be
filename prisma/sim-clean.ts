import { fileURLToPath } from "node:url";
import type { PrismaClient } from "@prisma/client";

const DOMAIN = "sim.vanta.test";

/** Deletes everything the demo simulator created. Real users and their orders are untouched. */
export async function cleanSimulatorData(prisma: PrismaClient) {
  const owned = { user: { email: { endsWith: `@${DOMAIN}` } } };
  const orders = await prisma.order.deleteMany({ where: owned }); // OrderItems cascade
  const users = await prisma.user.deleteMany({ where: { email: { endsWith: `@${DOMAIN}` } } }); // Carts cascade
  const events = await prisma.storeEvent.deleteMany();
  const products = await prisma.catalogProduct.deleteMany();
  return { orders: orders.count, users: users.count, events: events.count, products: products.count };
}

async function main() {
  const { prisma } = await import("../src/lib/prisma.js");
  const r = await cleanSimulatorData(prisma);
  console.log(`Removed ${r.users} simulated users, ${r.orders} orders, ${r.events} events, ${r.products} catalog products`);
  await prisma.$disconnect();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
