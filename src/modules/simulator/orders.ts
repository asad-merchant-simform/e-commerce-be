import { prisma } from "../../lib/prisma.js";
import { env } from "../../config/env.js";
import { computeTotals } from "../cart/pricing.js";
import type { Shopper } from "./shoppers.js";
import type { SimProduct } from "./catalog.js";
import { chance, pick, randInt } from "./util.js";

export type Line = { product: SimProduct; quantity: number };

const CITIES = ["Austin", "Berlin", "Mumbai", "Lisbon", "Osaka", "Toronto", "Leeds", "Lyon", "Pune", "Porto"];
const STREETS = ["Main St", "Oak Ave", "Park Rd", "Hill Lane", "River Way", "Station Rd"];

class OutOfStock extends Error {}

/**
 * Places one order. Pricing reuses computeTotals; stock is taken atomically so a shopper can never oversell.
 * Returns false if any line ran out of stock in the meantime (the shopper simply abandons).
 *
 * This deliberately does not call cart checkout(): that fetches every product from DummyJSON over HTTP, which
 * hundreds of simulated shoppers would hammer. The catalog is read from CatalogProduct instead.
 */
export async function placeOrder(shopper: Shopper, lines: Line[]): Promise<boolean> {
  const totals = computeTotals(lines.map((l) => ({ price: l.product.price, quantity: l.quantity })), env.TAX_RATE);
  try {
    await prisma.$transaction(async (tx) => {
      // Always lock stock rows in product-id order: concurrent orders locking in different orders deadlock.
      for (const l of [...lines].sort((a, b) => a.product.id - b.product.id)) {
        const { count } = await tx.catalogProduct.updateMany({
          where: { id: l.product.id, stock: { gte: l.quantity } },
          data: { stock: { decrement: l.quantity } },
        });
        if (count === 0) throw new OutOfStock();
      }
      const [{ nextval }] = await tx.$queryRaw<{ nextval: bigint }[]>`SELECT nextval(pg_get_serial_sequence('"Order"', 'orderSeq'))`;
      const seq = Number(nextval);
      const order = await tx.order.create({
        data: {
          orderSeq: seq,
          orderNumber: `VT-${10000 + seq}`,
          userId: shopper.id,
          status: "PENDING",
          subtotal: totals.subtotal,
          shippingCharge: totals.shippingCharge,
          tax: totals.tax,
          total: totals.total,
          delivery: chance(0.3) ? "EXPRESS" : "STANDARD",
          email: shopper.email,
          firstName: shopper.firstName,
          lastName: shopper.lastName,
          address: `${randInt(1, 999)} ${pick(STREETS)}`,
          city: pick(CITIES),
          postal: String(randInt(10000, 99999)),
        },
      });
      await tx.orderItem.createMany({
        data: lines.map((l) => ({
          orderId: order.id,
          productId: l.product.id,
          title: l.product.title,
          thumbnail: l.product.thumbnail,
          price: l.product.price,
          quantity: l.quantity,
        })),
      });
    });
    return true;
  } catch (e) {
    if (e instanceof OutOfStock) return false;
    throw e;
  }
}

/**
 * One lifecycle step for every eligible order. Each order advances with some probability per tick, so
 * delays vary naturally. Roughly 1 in 33 orders (by sequence) is "stalled" and moves very slowly,
 * which is what produces "Delayed" days on the fulfilment strip.
 */
export async function advanceOrders(): Promise<void> {
  await prisma.$executeRaw`UPDATE "Order" SET status = 'CANCELLED' WHERE status = 'PENDING' AND random() < 0.02`;
  await prisma.$executeRaw`UPDATE "Order" SET status = 'IN_PROGRESS' WHERE status = 'PENDING' AND random() < CASE WHEN "orderSeq" % 33 = 0 THEN 0.002 ELSE 0.3 END`;
  await prisma.$executeRaw`UPDATE "Order" SET status = 'SHIPPED' WHERE status = 'IN_PROGRESS' AND random() < CASE WHEN "orderSeq" % 33 = 0 THEN 0.002 ELSE 0.15 END`;
  await prisma.$executeRaw`UPDATE "Order" SET status = 'DELIVERED' WHERE status = 'SHIPPED' AND random() < 0.08`;
}
