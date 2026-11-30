import { Prisma, type OrderStatus } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { AppError } from "../../lib/errors.js";
import { getCart } from "../cart/service.js";
import { pickRandomStatus, type StatusPicker } from "./status.js";
import type { ShippingInput } from "./schema.js";

export type OrderSummary = {
  id: number;
  orderNumber: string;
  createdAt: string;
  status: OrderStatus;
  total: number;
  title: string;
  thumbnail: string;
  extraItems: number;
};

export type OrderDetail = OrderSummary & {
  subtotal: number;
  shippingCharge: number;
  tax: number;
  delivery: string;
  shipping: { email: string; firstName: string; lastName: string; address: string; city: string; postal: string };
  items: { productId: number; title: string; thumbnail: string; price: number; quantity: number }[];
};

type OrderWithItems = Prisma.OrderGetPayload<{ include: { items: true } }>;

const num = (d: Prisma.Decimal) => d.toNumber();

function toSummary(o: OrderWithItems): OrderSummary {
  return {
    id: o.id,
    orderNumber: o.orderNumber,
    createdAt: o.createdAt.toISOString(),
    status: o.status,
    total: num(o.total),
    title: o.items[0]?.title ?? "",
    thumbnail: o.items[0]?.thumbnail ?? "",
    extraItems: Math.max(o.items.length - 1, 0),
  };
}

function toDetail(o: OrderWithItems): OrderDetail {
  return {
    ...toSummary(o),
    subtotal: num(o.subtotal),
    shippingCharge: num(o.shippingCharge),
    tax: num(o.tax),
    delivery: o.delivery.toLowerCase(),
    shipping: { email: o.email, firstName: o.firstName, lastName: o.lastName, address: o.address, city: o.city, postal: o.postal },
    items: o.items.map((i) => ({ productId: i.productId, title: i.title, thumbnail: i.thumbnail, price: num(i.price), quantity: i.quantity })),
  };
}

export async function checkout(
  userId: number,
  input: ShippingInput,
  pick: StatusPicker = pickRandomStatus,
): Promise<OrderDetail> {
  // Upstream HTTP happens before the transaction so no DB connection is held during it.
  const before = await prisma.cartItem.findMany({ where: { cart: { userId } }, select: { productId: true } });
  const view = await getCart(userId);
  if (view.items.length === 0) throw new AppError(400, "CART_EMPTY", "Your cart is empty");
  const status = pick();
  // Rows that existed but are absent from the view vanished upstream: they are cleared with the cart, not ordered.
  const ordered = new Set(view.items.map((i) => i.id));
  const vanished = new Set(before.map((r) => r.productId).filter((id) => !ordered.has(id)));

  const order = await prisma.$transaction(async (tx) => {
    const cart = await tx.cart.findUniqueOrThrow({ where: { userId } });
    // Serialise concurrent checkouts for the same cart.
    await tx.$queryRaw`SELECT id FROM "Cart" WHERE id = ${cart.id} FOR UPDATE`;
    const rows = await tx.cartItem.findMany({ where: { cartId: cart.id } });
    const qty = new Map(view.items.map((i) => [i.id, i.quantity]));
    // Two-sided: every ordered line is unchanged, and no row exists that was neither ordered nor known-vanished.
    const unchanged =
      view.items.every((i) => rows.some((r) => r.productId === i.id && r.quantity === i.quantity)) &&
      rows.every((r) => qty.has(r.productId) || vanished.has(r.productId));
    if (!unchanged) throw new AppError(409, "CART_CHANGED", "Your cart changed, please review it and try again");

    const [{ nextval }] = await tx.$queryRaw<{ nextval: bigint }[]>`SELECT nextval(pg_get_serial_sequence('"Order"', 'orderSeq'))`;
    const seq = Number(nextval);
    const created = await tx.order.create({
      data: {
        orderSeq: seq,
        orderNumber: `VT-${10000 + seq}`,
        userId,
        status,
        subtotal: view.subtotal,
        shippingCharge: view.shippingCharge,
        tax: view.tax,
        total: view.total,
        delivery: input.delivery === "express" ? "EXPRESS" : "STANDARD",
        email: input.email,
        firstName: input.firstName,
        lastName: input.lastName,
        address: input.address,
        city: input.city,
        postal: input.postal,
      },
    });
    await tx.orderItem.createMany({
      data: view.items.map((i) => ({ orderId: created.id, productId: i.id, title: i.title, thumbnail: i.thumbnail, price: i.price, quantity: i.quantity })),
    });
    await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
    return tx.order.findUniqueOrThrow({ where: { id: created.id }, include: { items: { orderBy: { id: "asc" } } } });
  });
  return toDetail(order);
}

export async function listOrders(userId: number): Promise<OrderSummary[]> {
  const orders = await prisma.order.findMany({
    where: { userId },
    orderBy: { id: "desc" },
    include: { items: { orderBy: { id: "asc" } } },
  });
  return orders.map(toSummary);
}

export async function getOrder(userId: number, id: number): Promise<OrderDetail> {
  const order = await prisma.order.findFirst({ where: { id, userId }, include: { items: { orderBy: { id: "asc" } } } });
  if (!order) throw new AppError(404, "ORDER_NOT_FOUND", "Order not found");
  return toDetail(order);
}
