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
import { computeTotals } from "./pricing.js";
import { env } from "../../config/env.js";

const CATALOG: Record<number, { id: number; title: string; description: string; category: string; price: number; thumbnail: string }> = {
  1: { id: 1, title: "Phone", description: "d1", category: "smartphones", price: 100, thumbnail: "t1" },
  2: { id: 2, title: "Apple", description: "d2", category: "groceries", price: 2.5, thumbnail: "t2" },
};
const app = createApp();

beforeEach(async () => {
  await resetDb();
  vi.mocked(dj.getProduct).mockReset().mockImplementation(async (id: number) => {
    const p = CATALOG[id];
    if (!p) throw new AppError(404, "PRODUCT_NOT_FOUND", "Product not found");
    return p as never;
  });
  vi.mocked(dj.getProductsByIds).mockReset().mockImplementation(async (ids: number[]) => new Map(ids.map((id) => [id, (CATALOG[id] ?? null) as never])));
});
afterAll(() => prisma.$disconnect());

describe("auth required", () => {
  it.each([
    ["get", "/api/cart"],
    ["post", "/api/cart/items"],
    ["patch", "/api/cart/items/1"],
    ["delete", "/api/cart/items/1"],
  ] as const)("%s %s -> 401 without cookie", async (m, url) => {
    expect((await request(app)[m](url)).status).toBe(401);
  });
});

describe("cart", () => {
  it("empty cart view", async () => {
    const agent = await loginAgent(app);
    const res = await agent.get("/api/cart");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ items: [], totalItems: 0, subtotal: 0, shippingCharge: 0, tax: 0, total: 0 });
  });

  it("add creates item; totals match computeTotals", async () => {
    const agent = await loginAgent(app);
    const res = await agent.post("/api/cart/items").send({ productId: 1, quantity: 2 });
    expect(res.status).toBe(200);
    expect(res.body.items).toEqual([{ id: 1, title: "Phone", description: "d1", category: "smartphones", price: 100, thumbnail: "t1", quantity: 2 }]);
    expect(res.body).toMatchObject(computeTotals([{ price: 100, quantity: 2 }], env.TAX_RATE));
  });

  it("adding same product twice increments", async () => {
    const agent = await loginAgent(app);
    await agent.post("/api/cart/items").send({ productId: 1, quantity: 1 });
    const res = await agent.post("/api/cart/items").send({ productId: 1, quantity: 2 });
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0].quantity).toBe(3);
  });

  it.each([0, -1, 1.5, 100, "a", null])("add rejects quantity %j with 400", async (q) => {
    const agent = await loginAgent(app);
    const res = await agent.post("/api/cart/items").send({ productId: 1, quantity: q });
    expect(res.status).toBe(400);
    expect(await prisma.cartItem.count()).toBe(0);
  });

  it("increment past 99 -> 400 QUANTITY_LIMIT, quantity unchanged", async () => {
    const agent = await loginAgent(app);
    await agent.post("/api/cart/items").send({ productId: 1, quantity: 98 });
    const res = await agent.post("/api/cart/items").send({ productId: 1, quantity: 2 });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("QUANTITY_LIMIT");
    expect((await prisma.cartItem.findFirstOrThrow()).quantity).toBe(98);
  });

  it("adding a product upstream 404s -> 404 and no CartItem", async () => {
    const agent = await loginAgent(app);
    const res = await agent.post("/api/cart/items").send({ productId: 999, quantity: 1 });
    expect(res.status).toBe(404);
    expect(await prisma.cartItem.count()).toBe(0);
  });

  it("PATCH adds to the existing quantity", async () => {
    const agent = await loginAgent(app);
    await agent.post("/api/cart/items").send({ productId: 1, quantity: 5 });
    const res = await agent.patch("/api/cart/items/1").send({ quantity: 2 });
    expect(res.status).toBe(200);
    expect(res.body.items[0].quantity).toBe(7);
  });

  it("PATCH with a negative value decrements; reaching exactly 0 removes the line", async () => {
    const agent = await loginAgent(app);
    await agent.post("/api/cart/items").send({ productId: 1, quantity: 5 });
    expect((await agent.patch("/api/cart/items/1").send({ quantity: -2 })).body.items[0].quantity).toBe(3);
    expect((await agent.patch("/api/cart/items/1").send({ quantity: -3 })).body.items).toEqual([]);
  });

  it("PATCH removing more than is in the cart -> 400 INSUFFICIENT_QUANTITY, says how many exist, nothing changes", async () => {
    const agent = await loginAgent(app);
    await agent.post("/api/cart/items").send({ productId: 1, quantity: 20 });
    const res = await agent.patch("/api/cart/items/1").send({ quantity: -50 });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INSUFFICIENT_QUANTITY");
    expect(res.body.error.message).toBe("Cannot remove 50 items: only 20 in the cart");
    expect((await prisma.cartItem.findFirstOrThrow()).quantity).toBe(20);
  });

  it("PATCH removing exactly the quantity in the cart removes the line", async () => {
    const agent = await loginAgent(app);
    await agent.post("/api/cart/items").send({ productId: 1, quantity: 20 });
    const res = await agent.patch("/api/cart/items/1").send({ quantity: -20 });
    expect(res.status).toBe(200);
    expect(res.body.items).toEqual([]);
  });

  it("singular wording when 1 item in cart", async () => {
    const agent = await loginAgent(app);
    await agent.post("/api/cart/items").send({ productId: 1, quantity: 1 });
    const res = await agent.patch("/api/cart/items/1").send({ quantity: -2 });
    expect(res.body.error.message).toBe("Cannot remove 2 items: only 1 in the cart");
  });

  it("PATCH past 99 -> 400 QUANTITY_LIMIT, quantity unchanged", async () => {
    const agent = await loginAgent(app);
    await agent.post("/api/cart/items").send({ productId: 1, quantity: 98 });
    const res = await agent.patch("/api/cart/items/1").send({ quantity: 2 });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("QUANTITY_LIMIT");
    expect((await prisma.cartItem.findFirstOrThrow()).quantity).toBe(98);
  });

  it.each([0, 1.5, 100, -100, "a", null])("PATCH rejects quantity %j with 400", async (q) => {
    const agent = await loginAgent(app);
    await agent.post("/api/cart/items").send({ productId: 1, quantity: 5 });
    expect((await agent.patch("/api/cart/items/1").send({ quantity: q })).status).toBe(400);
    expect((await prisma.cartItem.findFirstOrThrow()).quantity).toBe(5);
  });

  it("PATCH on an item not in the cart -> 404 ITEM_NOT_IN_CART", async () => {
    const agent = await loginAgent(app);
    const res = await agent.patch("/api/cart/items/2").send({ quantity: 1 });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("ITEM_NOT_IN_CART");
  });

  it("invalid productId param -> 400", async () => {
    const agent = await loginAgent(app);
    expect((await agent.delete("/api/cart/items/abc")).status).toBe(400);
    expect((await agent.patch("/api/cart/items/0").send({ quantity: 1 })).status).toBe(400);
  });

  it("DELETE is idempotent", async () => {
    const agent = await loginAgent(app);
    await agent.post("/api/cart/items").send({ productId: 1, quantity: 1 });
    expect((await agent.delete("/api/cart/items/1")).status).toBe(200);
    const again = await agent.delete("/api/cart/items/1");
    expect(again.status).toBe(200);
    expect(again.body.items).toEqual([]);
  });

  it("product vanished upstream is omitted from view and totals", async () => {
    const agent = await loginAgent(app);
    await agent.post("/api/cart/items").send({ productId: 1, quantity: 1 });
    await agent.post("/api/cart/items").send({ productId: 2, quantity: 2 });
    vi.mocked(dj.getProductsByIds).mockImplementation(async (ids: number[]) => new Map(ids.map((id) => [id, (id === 1 ? CATALOG[1] : null) as never])));
    const res = await agent.get("/api/cart");
    expect(res.body.items.map((i: { id: number }) => i.id)).toEqual([1]);
    expect(res.body.subtotal).toBe(100);
  });

  it("carts of two users are independent", async () => {
    const a = await loginAgent(app);
    const b = await loginAgent(app, "second@example.com", "another-pass");
    await a.post("/api/cart/items").send({ productId: 1, quantity: 1 });
    expect((await b.get("/api/cart")).body.items).toEqual([]);
    expect((await a.get("/api/cart")).body.items).toHaveLength(1);
  });
});
