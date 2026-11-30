import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import request from "supertest";
import { AppError } from "../../lib/errors.js";

vi.mock("../../lib/dummyjson.js", () => ({
  getProduct: vi.fn(),
  getProductsByIds: vi.fn(),
  listProducts: vi.fn(),
}));

import * as dj from "../../lib/dummyjson.js";
import { createApp } from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { resetDb } from "../../test/db.js";
import { loginAgent } from "../../test/helpers.js";
import { computeTotals } from "../cart/pricing.js";
import { env } from "../../config/env.js";

type P = { id: number; title: string; description: string; category: string; price: number; thumbnail: string | undefined };
let CATALOG: Record<number, P>;
const app = createApp({ pickStatus: () => "SHIPPED" });

const FORM = {
  email: "buyer@example.com", firstName: "Alex", lastName: "Morgan", address: "1 Main St", city: "Town",
  postal: "12345", delivery: "standard", card: "123456789012", expiry: "12/30", cvc: "123", cardName: "Alex Morgan",
};

beforeEach(async () => {
  await resetDb();
  CATALOG = {
    1: { id: 1, title: "Phone", description: "d1", category: "smartphones", price: 100, thumbnail: "t1" },
    2: { id: 2, title: "Apple", description: "d2", category: "groceries", price: 2.5, thumbnail: "t2" },
  };
  vi.mocked(dj.getProduct).mockReset().mockImplementation(async (id: number) => {
    const p = CATALOG[id];
    if (!p) throw new AppError(404, "PRODUCT_NOT_FOUND", "Product not found");
    return p as never;
  });
  vi.mocked(dj.getProductsByIds).mockReset().mockImplementation(
    async (ids: number[]) => new Map(ids.map((id) => [id, (CATALOG[id] ?? null) as never])),
  );
});
afterAll(() => prisma.$disconnect());

async function filledCart() {
  const agent = await loginAgent(app);
  await agent.post("/api/cart/items").send({ productId: 1, quantity: 2 });
  await agent.post("/api/cart/items").send({ productId: 2, quantity: 4 });
  return agent;
}

describe("POST /api/cart/checkout", () => {
  it("creates order with injected status, snapshot prices, totals; clears cart", async () => {
    const agent = await filledCart();
    const res = await agent.post("/api/cart/checkout").send(FORM);
    expect(res.status).toBe(201);
    const expected = computeTotals([{ price: 100, quantity: 2 }, { price: 2.5, quantity: 4 }], env.TAX_RATE);
    expect(res.body).toMatchObject({
      status: "SHIPPED", subtotal: expected.subtotal, shippingCharge: expected.shippingCharge, tax: expected.tax,
      total: expected.total, delivery: "standard", title: "Phone", extraItems: 1,
      shipping: { email: FORM.email, firstName: "Alex", lastName: "Morgan", address: "1 Main St", city: "Town", postal: "12345" },
    });
    expect(res.body.orderNumber).toMatch(/^VT-\d{5,}$/);
    expect(res.body.items).toEqual([
      { productId: 1, title: "Phone", thumbnail: "t1", price: 100, quantity: 2 },
      { productId: 2, title: "Apple", thumbnail: "t2", price: 2.5, quantity: 4 },
    ]);
    expect((await agent.get("/api/cart")).body.items).toEqual([]);
  });

  it("order numbers are unique and increasing", async () => {
    const agent = await filledCart();
    const a = await agent.post("/api/cart/checkout").send(FORM);
    await agent.post("/api/cart/items").send({ productId: 1, quantity: 1 });
    const b = await agent.post("/api/cart/checkout").send(FORM);
    expect(Number(b.body.orderNumber.slice(3))).toBeGreaterThan(Number(a.body.orderNumber.slice(3)));
  });

  it("empty cart -> 400 CART_EMPTY and no order", async () => {
    const agent = await loginAgent(app);
    const res = await agent.post("/api/cart/checkout").send(FORM);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("CART_EMPTY");
    expect(await prisma.order.count()).toBe(0);
  });

  it.each([
    ["short card", { card: "12345678901" }],
    ["letters in card", { card: "12345678901a" }],
    ["bad month", { expiry: "13/25" }],
    ["short cvc", { cvc: "12" }],
    ["bad delivery", { delivery: "teleport" }],
    ["blank address", { address: "   " }],
    ["bad email", { email: "nope" }],
  ])("invalid %s -> 400, no order, cart untouched", async (_n, override) => {
    const agent = await filledCart();
    const res = await agent.post("/api/cart/checkout").send({ ...FORM, ...override });
    expect(res.status).toBe(400);
    expect(await prisma.order.count()).toBe(0);
    expect(await prisma.cartItem.count()).toBe(2);
  });

  it("accepts expiry with spaces around slash (FE style)", async () => {
    const agent = await filledCart();
    await agent.post("/api/cart/checkout").send({ ...FORM, expiry: "12 / 30" }).expect(201);
  });

  it("failure after the order row is written rolls everything back", async () => {
    const agent = await filledCart();
    CATALOG[2].thumbnail = undefined; // makes the OrderItem insert fail after Order insert
    const res = await agent.post("/api/cart/checkout").send(FORM);
    expect(res.status).toBe(500);
    expect(await prisma.order.count()).toBe(0);
    expect(await prisma.cartItem.count()).toBe(2);
  });

  it("two concurrent checkouts create exactly one order", async () => {
    const agent = await filledCart();
    const [a, b] = await Promise.all([agent.post("/api/cart/checkout").send(FORM), agent.post("/api/cart/checkout").send(FORM)]);
    expect([a.status, b.status].filter((x) => x === 201)).toHaveLength(1);
    expect([a.status, b.status].find((x) => x !== 201)).toBeGreaterThanOrEqual(400);
    expect(await prisma.order.count()).toBe(1);
  });

  it("never persists or echoes card data", async () => {
    const agent = await filledCart();
    const res = await agent.post("/api/cart/checkout").send(FORM);
    const dump = JSON.stringify([res.body, await prisma.order.findMany(), await prisma.orderItem.findMany()]);
    expect(dump).not.toContain(FORM.card);
    expect(dump).not.toContain(`"${FORM.cvc}"`);
  });

  it("401 without cookie", async () => {
    expect((await request(app).post("/api/cart/checkout").send(FORM)).status).toBe(401);
  });
});

describe("orders read endpoints", () => {
  it("GET /orders lists newest first with title/extraItems", async () => {
    const agent = await filledCart();
    await agent.post("/api/cart/checkout").send(FORM);
    await agent.post("/api/cart/items").send({ productId: 2, quantity: 1 });
    await agent.post("/api/cart/checkout").send(FORM);
    const res = await agent.get("/api/orders");
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
    expect(res.body[0]).toMatchObject({ title: "Apple", thumbnail: "t2", extraItems: 0, status: "SHIPPED" });
    expect(res.body[1]).toMatchObject({ title: "Phone", thumbnail: "t1", extraItems: 1 });
    expect(res.body[0].id).toBeGreaterThan(res.body[1].id);
  });

  it("GET /orders/:id returns detail; another user's or unknown id -> 404; bad id -> 400", async () => {
    const agent = await filledCart();
    const created = await agent.post("/api/cart/checkout").send(FORM);
    const ok = await agent.get(`/api/orders/${created.body.id}`);
    expect(ok.status).toBe(200);
    expect(ok.body.items).toHaveLength(2);
    expect(ok.body.thumbnail).toBe("t1");
    const other = await loginAgent(app, "second@example.com", "another-pass");
    expect((await other.get(`/api/orders/${created.body.id}`)).status).toBe(404);
    expect((await agent.get("/api/orders/99999")).body.error.code).toBe("ORDER_NOT_FOUND");
    expect((await agent.get("/api/orders/abc")).status).toBe(400);
  });

  it("later upstream price change does not alter a stored order", async () => {
    const agent = await filledCart();
    const created = await agent.post("/api/cart/checkout").send(FORM);
    CATALOG[1].price = 999;
    const res = await agent.get(`/api/orders/${created.body.id}`);
    expect(res.body.items[0].price).toBe(100);
    expect(res.body.total).toBe(created.body.total);
  });

  it("401 without cookie", async () => {
    expect((await request(app).get("/api/orders")).status).toBe(401);
    expect((await request(app).get("/api/orders/1")).status).toBe(401);
  });
});
