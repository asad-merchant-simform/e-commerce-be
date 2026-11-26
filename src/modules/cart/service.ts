import type { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { AppError } from "../../lib/errors.js";
import { getProduct, getProductsByIds } from "../../lib/dummyjson.js";
import { env } from "../../config/env.js";
import { computeTotals, type Totals } from "./pricing.js";

export const MAX_QUANTITY = 99;

export type CartLine = {
  id: number;
  title: string;
  description: string;
  category: string;
  price: number;
  thumbnail: string;
  quantity: number;
};
export type CartView = { items: CartLine[] } & Totals;

const ensureCart = (userId: number) =>
  prisma.cart.upsert({ where: { userId }, update: {}, create: { userId } });

export async function getCart(userId: number): Promise<CartView> {
  const cart = await ensureCart(userId);
  const rows = await prisma.cartItem.findMany({ where: { cartId: cart.id }, orderBy: { id: "asc" } });
  const products = await getProductsByIds(rows.map((r) => r.productId));
  const items: CartLine[] = [];
  for (const row of rows) {
    const p = products.get(row.productId);
    if (!p) continue; // vanished upstream: omit from view and totals
    items.push({
      id: p.id,
      title: p.title,
      description: p.description,
      category: p.category,
      price: p.price,
      thumbnail: p.thumbnail,
      quantity: row.quantity,
    });
  }
  return { items, ...computeTotals(items, env.TAX_RATE) };
}

/** Runs fn in a transaction holding a row lock on the user's cart, serialising it with other cart mutations and checkout. */
export async function withCartLock<T>(userId: number, fn: (tx: Prisma.TransactionClient, cartId: number) => Promise<T>): Promise<T> {
  const cart = await ensureCart(userId);
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Cart" WHERE id = ${cart.id} FOR UPDATE`;
    return fn(tx, cart.id);
  });
}

export async function addItem(userId: number, productId: number, quantity: number): Promise<CartView> {
  await getProduct(productId); // throws 404 / 502 before anything is written
  await withCartLock(userId, async (tx, cartId) => {
    const where = { cartId_productId: { cartId, productId } };
    const existing = await tx.cartItem.findUnique({ where });
    const next = (existing?.quantity ?? 0) + quantity;
    if (next > MAX_QUANTITY) throw new AppError(400, "QUANTITY_LIMIT", `Quantity per item is limited to ${MAX_QUANTITY}`);
    await tx.cartItem.upsert({ where, update: { quantity: next }, create: { cartId, productId, quantity } });
  });
  return getCart(userId);
}

/** Adds `delta` (may be negative) to the line's quantity; exactly 0 removes the line, below 0 is rejected. */
export async function adjustQuantity(userId: number, productId: number, delta: number): Promise<CartView> {
  await withCartLock(userId, async (tx, cartId) => {
    const where = { cartId_productId: { cartId, productId } };
    const existing = await tx.cartItem.findUnique({ where });
    if (!existing) throw new AppError(404, "ITEM_NOT_IN_CART", "Item is not in the cart");
    const next = existing.quantity + delta;
    if (next > MAX_QUANTITY) throw new AppError(400, "QUANTITY_LIMIT", `Quantity per item is limited to ${MAX_QUANTITY}`);
    if (next < 0) {
      throw new AppError(400, "INSUFFICIENT_QUANTITY", `Cannot remove ${-delta} items: only ${existing.quantity} in the cart`);
    }
    if (next === 0) await tx.cartItem.delete({ where });
    else await tx.cartItem.update({ where, data: { quantity: next } });
  });
  return getCart(userId);
}

export async function removeItem(userId: number, productId: number): Promise<CartView> {
  await withCartLock(userId, (tx, cartId) => tx.cartItem.deleteMany({ where: { cartId, productId } }));
  return getCart(userId);
}
