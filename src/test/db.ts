import { prisma } from "../lib/prisma.js";

export async function resetDb(): Promise<void> {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE "OrderItem", "Order", "CartItem", "Cart", "User", "StoreEvent", "CatalogProduct" RESTART IDENTITY CASCADE',
  );
}
