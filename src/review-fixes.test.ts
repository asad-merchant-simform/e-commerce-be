import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import request from "supertest";
import { AppError } from "./lib/errors.js";

vi.mock("./lib/dummyjson.js", () => ({
  getProduct: vi.fn(),
  getProductsByIds: vi.fn(),
  listProducts: vi.fn(),
}));

import * as dj from "./lib/dummyjson.js";
import { createApp } from "./app.js";
import { prisma } from "./lib/prisma.js";
import { resetDb } from "./test/db.js";
import { loginAgent } from "./test/helpers.js";

const CATALOG: Record<number, object> = {
  1: { id: 1, title: "Phone", description: "d", category: "c", price: 100, thumbnail: "t" },
  7: { id: 7, title: "Late", description: "d", category: "c", price: 10, thumbnail: "t" },
};
const app = createApp();
const FORM = { email: "a@b.com", firstName: "A", lastName: "B", address: "x", city: "y", postal: "1", delivery: "standard", card: "123456789012", expiry: "01/30", cvc: "123", cardName: "A B" };
const byIds = async (ids: number[]) => new Map(ids.map((i) => [i, (CATALOG[i] ?? null) as never]));

beforeEach(async () => {
  await resetDb();
  vi.mocked(dj.getProduct).mockReset().mockImplementation(async (id: number) => {
    if (!CATALOG[id]) throw new AppError(404, "PRODUCT_NOT_FOUND", "nf");
    return CATALOG[id] as never;
  });
  vi.mocked(dj.getProductsByIds).mockReset().mockImplementation(byIds);
});
afterAll(() => prisma.$disconnect());

describe("review fix 1: body-parser errors", () => {
  it("malformed JSON -> 400, never 500, and body is not logged", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await request(app).post("/api/cart/checkout").set("content-type", "application/json").send('{"card":"123412341234","cvc":"123",');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_JSON");
    expect(JSON.stringify(spy.mock.calls)).not.toContain("123412341234");
    spy.mockRestore();
  });

  it("oversized body -> 413", async () => {
    const res = await request(app).post("/api/auth/login").set("content-type", "application/json").send(JSON.stringify({ email: "a@b.com", password: "x".repeat(200_000) }));
    expect(res.status).toBe(413);
  });

  it("unknown error logging excludes err.body", async () => {
    const { errorHandler } = await import("./middleware/error.js");
    const prev = process.env.NODE_ENV;
    process.env.NODE_ENV = "development";
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const err = Object.assign(new Error("boom"), { body: "SECRET-CARD-123412341234" });
    const res = { status: () => ({ json: () => {} }) } as never;
    errorHandler(err, {} as never, res, () => {});
    expect(JSON.stringify(spy.mock.calls)).not.toContain("SECRET-CARD");
    spy.mockRestore();
    process.env.NODE_ENV = prev;
  });
});

describe("review fix 2: checkout must not delete un-ordered cart rows", () => {
  it("row added after the cart view was read -> 409, row kept, no order", async () => {
    const agent = await loginAgent(app);
    await agent.post("/api/cart/items").send({ productId: 1, quantity: 1 });
    vi.mocked(dj.getProductsByIds).mockImplementationOnce(async (ids: number[]) => {
      const result = await byIds(ids);
      const cart = await prisma.cart.findFirstOrThrow();
      await prisma.cartItem.create({ data: { cartId: cart.id, productId: 7, quantity: 1 } }); // "tab B" adds product 7
      return result;
    });
    const res = await agent.post("/api/cart/checkout").send(FORM);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("CART_CHANGED");
    expect(await prisma.order.count()).toBe(0);
    expect(await prisma.cartItem.count()).toBe(2);
  });

  it("product vanished upstream does not block checkout and its row is cleared", async () => {
    const agent = await loginAgent(app);
    await agent.post("/api/cart/items").send({ productId: 1, quantity: 1 });
    await agent.post("/api/cart/items").send({ productId: 7, quantity: 1 });
    delete CATALOG[7];
    try {
      await agent.post("/api/cart/checkout").send(FORM).expect(201);
      expect(await prisma.cartItem.count()).toBe(0);
    } finally {
      CATALOG[7] = { id: 7, title: "Late", description: "d", category: "c", price: 10, thumbnail: "t" };
    }
  });

  it("concurrent adds of the same product are not lost", async () => {
    const agent = await loginAgent(app);
    await Promise.all([1, 2, 3, 4, 5].map(() => agent.post("/api/cart/items").send({ productId: 1, quantity: 1 })));
    expect((await prisma.cartItem.findFirstOrThrow()).quantity).toBe(5);
  });
});

describe("review fix 3: ids beyond int32 -> 400", () => {
  it.each([
    ["get", "/api/orders/3000000000"],
    ["patch", "/api/cart/items/3000000000"],
    ["delete", "/api/cart/items/3000000000"],
  ] as const)("%s %s", async (m, url) => {
    const agent = await loginAgent(app);
    const res = await agent[m](url).send({ quantity: 1 });
    expect(res.status).toBe(400);
  });

  it("POST /cart/items with huge productId -> 400", async () => {
    const agent = await loginAgent(app);
    expect((await agent.post("/api/cart/items").send({ productId: 3000000000, quantity: 1 })).status).toBe(400);
  });
});
