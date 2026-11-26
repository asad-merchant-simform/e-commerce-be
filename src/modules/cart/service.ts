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

export async function addItem(userId: number, productId: number, quantity: number): Promise<CartView> {
  await getProduct(productId); // throws 404 / 502 before anything is written
  const cart = await ensureCart(userId);
  const existing = await prisma.cartItem.findUnique({ where: { cartId_productId: { cartId: cart.id, productId } } });
  const next = (existing?.quantity ?? 0) + quantity;
  if (next > MAX_QUANTITY) throw new AppError(400, "QUANTITY_LIMIT", `Quantity per item is limited to ${MAX_QUANTITY}`);
  await prisma.cartItem.upsert({
    where: { cartId_productId: { cartId: cart.id, productId } },
    update: { quantity: next },
    create: { cartId: cart.id, productId, quantity },
  });
  return getCart(userId);
}

export async function setQuantity(userId: number, productId: number, quantity: number): Promise<CartView> {
  const cart = await ensureCart(userId);
  const where = { cartId_productId: { cartId: cart.id, productId } };
  const existing = await prisma.cartItem.findUnique({ where });
  if (!existing) throw new AppError(404, "ITEM_NOT_IN_CART", "Item is not in the cart");
  if (quantity === 0) await prisma.cartItem.delete({ where });
  else await prisma.cartItem.update({ where, data: { quantity } });
  return getCart(userId);
}

export async function removeItem(userId: number, productId: number): Promise<CartView> {
  const cart = await ensureCart(userId);
  await prisma.cartItem.deleteMany({ where: { cartId: cart.id, productId } });
  return getCart(userId);
}
