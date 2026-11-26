import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import request from "supertest";

vi.mock("./lib/dummyjson.js", () => {
  const catalog: Record<number, object> = {
    1: { id: 1, title: "Phone", description: "d", category: "smartphones", price: 100, thumbnail: "t" },
    2: { id: 2, title: "Apple", description: "d", category: "groceries", price: 5, thumbnail: "t" },
  };
  return {
    getProduct: async (id: number) => catalog[id],
    getProductsByIds: async (ids: number[]) => new Map(ids.map((i) => [i, catalog[i] ?? null])),
    listProducts: async () => ({ products: [], total: 0, skip: 0, limit: 10 }),
  };
});

import { createApp } from "./app.js";
import { prisma } from "./lib/prisma.js";
import { resetDb } from "./test/db.js";
import { loginAgent } from "./test/helpers.js";
import { env } from "./config/env.js";

const app = createApp();
beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

describe("end to end", () => {
  it("login → cart → checkout → orders → logout", async () => {
    const agent = await loginAgent(app);
    await agent.post("/api/cart/items").send({ productId: 1, quantity: 1 }).expect(200);
    await agent.post("/api/cart/items").send({ productId: 2, quantity: 2 }).expect(200);
    expect((await agent.get("/api/cart")).body.items).toHaveLength(2);
    const form = { email: "a@b.com", firstName: "A", lastName: "B", address: "x", city: "y", postal: "1", delivery: "express", card: "123456789012", expiry: "01/30", cvc: "123", cardName: "A B" };
    const order = await agent.post("/api/cart/checkout").send(form).expect(201);
    expect(["PENDING", "IN_PROGRESS", "SHIPPED", "DELIVERED", "CANCELLED"]).toContain(order.body.status);
    expect((await agent.get("/api/orders")).body).toHaveLength(1);
    expect((await agent.get(`/api/orders/${order.body.id}`)).body.delivery).toBe("express");
    expect((await agent.get("/api/cart")).body.items).toEqual([]);
    await agent.post("/api/auth/logout").expect(200);
    expect((await agent.get("/api/orders")).status).toBe(401);
  });

  it("CORS advertises only the configured origin, with credentials", async () => {
    const ok = await request(app).get("/api/health").set("Origin", env.CLIENT_ORIGIN);
    expect(ok.headers["access-control-allow-origin"]).toBe(env.CLIENT_ORIGIN);
    expect(ok.headers["access-control-allow-credentials"]).toBe("true");
    const bad = await request(app).get("/api/health").set("Origin", "http://evil.example");
    // A fixed-origin cors config always advertises the configured origin; the browser rejects mismatches.
    expect(bad.headers["access-control-allow-origin"]).toBe(env.CLIENT_ORIGIN);
    expect(bad.headers["access-control-allow-origin"]).not.toBe("*");
  });
});
