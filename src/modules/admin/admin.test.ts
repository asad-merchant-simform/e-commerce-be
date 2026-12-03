import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import request from "supertest";
import type { OrderStatus } from "@prisma/client";
import { createApp } from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { resetDb } from "../../test/db.js";
import { loginAgent, TEST_EMAIL, TEST_PASSWORD } from "../../test/helpers.js";
import type { SimulatorControl } from "../simulator/simulator.js";

const sim: SimulatorControl = {
  start: vi.fn(),
  stop: vi.fn(async () => undefined),
  touch: vi.fn(),
  status: vi.fn(() => ({ state: "running" as const, shoppers: 5, ordersPlaced: 2, startedAt: null, lastError: null })),
};
const app = createApp({ simulator: sim });

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
// Midday UTC today keeps "today" and "yesterday" unambiguous whatever time the test runs.
const todayNoon = () => new Date(Math.floor(Date.now() / DAY) * DAY + 12 * HOUR);
const ago = (days: number) => new Date(todayNoon().getTime() - days * DAY);

let userId: number;
let seq = 0;
async function order(opts: { total: number; status?: OrderStatus; at?: Date; first?: string; last?: string; items?: { productId: number; price: number; quantity: number }[]; delivery?: "STANDARD" | "EXPRESS" }) {
  seq++;
  return prisma.order.create({
    data: {
      orderSeq: 1000 + seq, orderNumber: `VT-${11000 + seq}`, userId, status: opts.status ?? "DELIVERED",
      subtotal: opts.total, shippingCharge: 0, tax: 0, total: opts.total, delivery: opts.delivery ?? "STANDARD",
      email: "c@example.com", firstName: opts.first ?? "Alex", lastName: opts.last ?? "Morgan",
      address: "1 St", city: "Town", postal: "1", createdAt: opts.at ?? todayNoon(),
      items: { create: (opts.items ?? [{ productId: 1, price: opts.total, quantity: 1 }]).map((i) => ({ ...i, title: `P${i.productId}`, thumbnail: "t" })) },
    },
  });
}
const product = (id: number, over: Partial<{ category: string; price: number; stock: number; published: boolean }> = {}) =>
  prisma.catalogProduct.create({ data: { id, title: `P${id}`, category: over.category ?? "bags", price: over.price ?? 10, thumbnail: "t", stock: over.stock ?? 50, published: over.published ?? true } });

beforeEach(async () => {
  await resetDb();
  seq = 0;
  vi.mocked(sim.start).mockClear();
  vi.mocked(sim.touch).mockClear();
  userId = (await prisma.user.create({ data: { email: "buyer@example.com", userName: "b", firstName: "B", lastName: "B", passwordHash: "x" } })).id;
});
afterAll(() => prisma.$disconnect());

describe("admin auth and simulator", () => {
  it("requires a session for every admin data route", async () => {
    for (const path of ["/overview", "/fulfilment", "/orders", "/products", "/simulator"]) {
      const res = await request(app).get(`/api/admin${path}`);
      expect(res.status, path).toBe(401);
    }
  });

  it("starts the simulator on successful admin login only", async () => {
    await prisma.user.create({ data: { email: TEST_EMAIL, userName: "u", firstName: "T", lastName: "U", passwordHash: "x" } });
    await request(app).post("/api/admin/auth/login").send({ email: TEST_EMAIL, password: "wrong" }).expect(401);
    expect(sim.start).not.toHaveBeenCalled();

    await loginAgent(app); // seeds a real hash for TEST_EMAIL, then logs in via the storefront route
    expect(sim.start).not.toHaveBeenCalled();
    const res = await request(app).post("/api/admin/auth/login").send({ email: TEST_EMAIL, password: TEST_PASSWORD }).expect(200);
    expect(res.body.email).toBe(TEST_EMAIL);
    expect(res.headers["set-cookie"]?.[0]).toContain("token=");
    expect(sim.start).toHaveBeenCalledTimes(1);
  });

  it("counts admin requests as a heartbeat and exposes status/stop", async () => {
    const agent = await loginAgent(app);
    await agent.get("/api/admin/orders").expect(200);
    expect(sim.touch).toHaveBeenCalled();
    expect((await agent.get("/api/admin/simulator").expect(200)).body.shoppers).toBe(5);
    await agent.post("/api/admin/simulator/stop").expect(200);
    expect(sim.stop).toHaveBeenCalled();
  });
});

describe("GET /admin/overview", () => {
  it("aggregates the current period against the previous one", async () => {
    await product(1, { category: "bags" });
    await product(2, { category: "audio" });
    await order({ total: 100, items: [{ productId: 1, price: 100, quantity: 1 }] });
    await order({ total: 300, items: [{ productId: 2, price: 150, quantity: 2 }], status: "SHIPPED" });
    await order({ total: 999, status: "CANCELLED" });
    await order({ total: 200, at: ago(40) }); // previous 30-day period
    // Only simulated shoppers' orders count as "Purchased".
    const sim1 = await prisma.user.create({ data: { email: "s1@sim.vanta.test", userName: "s1", firstName: "S", lastName: "1", passwordHash: "x" } });
    const prevUser = userId;
    userId = sim1.id;
    await order({ total: 5 });
    userId = prevUser;
    await prisma.storeEvent.createMany({
      data: [
        ...Array.from({ length: 10 }, () => ({ type: "VISIT" as const })),
        ...Array.from({ length: 5 }, () => ({ type: "PRODUCT_VIEW" as const })),
        ...Array.from({ length: 2 }, () => ({ type: "ADD_TO_CART" as const })),
        { type: "CHECKOUT_START" as const },
      ],
    });
    const agent = await loginAgent(app);

    const { body } = await agent.get("/api/admin/overview?range=30").expect(200);
    const kpi = (label: string) => body.kpis.find((k: { label: string }) => k.label === label);
    expect(kpi("Revenue").value).toBe(405); // cancelled excluded
    expect(kpi("Revenue").deltaPct).toBe(102.5); // 405 vs 200
    expect(kpi("Orders").value).toBe(4); // cancelled still counts as an order
    expect(kpi("Average order value").value).toBe(135); // 405 over 3 non-cancelled orders
    expect(kpi("New customers").deltaPct).toBeNull(); // nothing in the previous period
    expect(body.revenue).toHaveLength(30);
    expect(body.revenue.at(-1).current).toBe(405);
    expect(body.revenue.some((r: { previous: number }) => r.previous === 200)).toBe(true);
    expect(body.statusBreakdown).toEqual([
      { status: "PENDING", count: 0 }, { status: "IN_PROGRESS", count: 0 }, { status: "SHIPPED", count: 1 },
      { status: "DELIVERED", count: 2 }, { status: "CANCELLED", count: 1 },
    ]);
    expect(body.categorySales).toEqual([{ category: "audio", amount: 300 }, { category: "bags", amount: 105 }]);
    expect(body.funnel).toEqual([
      { stage: "Visitors", value: 10 },
      { stage: "Product views", value: 5, pctOfPrevious: 50 },
      { stage: "Added to cart", value: 2, pctOfPrevious: 40 },
      { stage: "Checkout started", value: 1, pctOfPrevious: 50 },
      { stage: "Purchased", value: 1, pctOfPrevious: 100 },
    ]);
  });

  it("counts awaiting orders and low / out of stock products for 'needs attention'", async () => {
    await product(1, { stock: 0 });
    await product(2, { stock: 8 });
    await product(3, { stock: 10 });
    await product(4, { stock: 11 });
    await product(5, { stock: 0, published: false }); // drafts are not alerts
    await order({ total: 10, status: "PENDING" });
    await order({ total: 10, status: "IN_PROGRESS" });
    await order({ total: 10, status: "SHIPPED" });
    const agent = await loginAgent(app);
    const { body } = await agent.get("/api/admin/overview").expect(200);
    expect(body.attention).toEqual({ orders: 2, low: 2, out: 1 });
    expect(body.revenue).toHaveLength(30); // default range
  });

  it("returns zeros, not errors, on an empty store, and rejects a bad range", async () => {
    const agent = await loginAgent(app);
    const { body } = await agent.get("/api/admin/overview?range=7").expect(200);
    expect(body.kpis.map((k: { value: number }) => k.value)).toEqual([0, 0, 0, 2]); // the seeded buyer and the logged-in user are new customers
    expect(body.kpis.every((k: { spark: number[] }) => k.spark.length === 7)).toBe(true);
    expect(body.funnel.every((f: { pctOfPrevious?: number }) => f.pctOfPrevious === undefined)).toBe(true);
    await agent.get("/api/admin/overview?range=15").expect(400);
  });
});

describe("GET /admin/fulfilment", () => {
  it("marks days with no orders, on-time orders and stuck orders", async () => {
    await order({ total: 10, status: "DELIVERED", at: ago(1) });
    await order({ total: 10, status: "PENDING", at: ago(2) }); // stuck long past the SLA
    await order({ total: 10, status: "DELIVERED", at: ago(2) });
    const agent = await loginAgent(app);
    const { body } = await agent.get("/api/admin/fulfilment").expect(200);
    expect(body).toHaveLength(30);
    const s = body.map((d: { state: string }) => d.state);
    expect(s.at(-2)).toBe("on-time"); // yesterday
    expect(s.at(-3)).toBe("delayed");
    expect(s.at(-1)).toBe("none");
  });
});

describe("GET /admin/orders", () => {
  beforeEach(async () => {
    await order({ total: 50, status: "PENDING", first: "Priya", last: "Shah", items: [{ productId: 1, price: 25, quantity: 2 }] });
    await order({ total: 60, status: "SHIPPED", first: "Jonas", last: "Weber" });
    await order({ total: 70, status: "DELIVERED", first: "Maria", last: "Lopez", delivery: "EXPRESS" });
    await order({ total: 80, status: "CANCELLED", first: "Chen", last: "Wei" });
  });

  it("lists newest first with tab counts and store-wide stats", async () => {
    const agent = await loginAgent(app);
    const { body } = await agent.get("/api/admin/orders").expect(200);
    expect(body.items.map((o: { id: string }) => o.id)).toEqual(["VT-11004", "VT-11003", "VT-11002", "VT-11001"]);
    expect(body.items[3]).toMatchObject({ customer: "Priya Shah", items: 2, total: 50, status: "PENDING", delivery: "STANDARD" });
    expect(body.counts).toEqual({ ALL: 4, PENDING: 1, IN_PROGRESS: 0, SHIPPED: 1, DELIVERED: 1, CANCELLED: 1 });
    expect(body.stats).toEqual({ orders: 4, awaitingShipment: 1, delivered: 1, revenue: 180 });
  });

  it("filters by status and search, and paginates", async () => {
    const agent = await loginAgent(app);
    const byStatus = (await agent.get("/api/admin/orders?status=SHIPPED").expect(200)).body;
    expect(byStatus.items.map((o: { customer: string }) => o.customer)).toEqual(["Jonas Weber"]);
    expect(byStatus.total).toBe(1);
    expect(byStatus.counts.ALL).toBe(4); // tabs stay stable when a status tab is selected

    const search = (await agent.get("/api/admin/orders?q=lopez").expect(200)).body;
    expect(search.items.map((o: { id: string }) => o.id)).toEqual(["VT-11003"]);
    expect(search.counts.ALL).toBe(1);
    expect((await agent.get("/api/admin/orders?q=vt-11002").expect(200)).body.items).toHaveLength(1);

    const page2 = (await agent.get("/api/admin/orders?page=2&pageSize=3").expect(200)).body;
    expect(page2.items).toHaveLength(1);
    expect(page2.total).toBe(4);
    await agent.get("/api/admin/orders?status=BOGUS").expect(400);
    await agent.get("/api/admin/orders?pageSize=1000").expect(400);
  });

  it("updates an order's status", async () => {
    const agent = await loginAgent(app);
    const res = await agent.patch("/api/admin/orders/VT-11001/status").send({ status: "IN_PROGRESS" }).expect(200);
    expect(res.body).toMatchObject({ id: "VT-11001", status: "IN_PROGRESS" });
    expect((await prisma.order.findUniqueOrThrow({ where: { orderNumber: "VT-11001" } })).status).toBe("IN_PROGRESS");
    await agent.patch("/api/admin/orders/VT-99999/status").send({ status: "SHIPPED" }).expect(404);
    await agent.patch("/api/admin/orders/VT-11001/status").send({ status: "NOPE" }).expect(400);
    await agent.patch("/api/admin/orders/not-an-order/status").send({ status: "SHIPPED" }).expect(400);
  });
});

describe("/admin/products", () => {
  it("returns catalog rows with summary, units sold in 30 days and best sellers", async () => {
    await product(1, { price: 10, stock: 5, category: "bags" });
    await product(2, { price: 20, stock: 0, category: "audio" });
    await product(3, { price: 30, stock: 100, category: "audio" });
    await order({ total: 10, items: [{ productId: 1, price: 10, quantity: 4 }] });
    await order({ total: 10, items: [{ productId: 3, price: 30, quantity: 9 }] });
    await order({ total: 10, items: [{ productId: 3, price: 30, quantity: 50 }], status: "CANCELLED" }); // ignored
    await order({ total: 10, items: [{ productId: 1, price: 10, quantity: 7 }], at: ago(45) }); // too old
    const agent = await loginAgent(app);
    const { body } = await agent.get("/api/admin/products").expect(200);
    expect(body.summary).toEqual({ products: 3, inventoryValue: 3050, low: 1, out: 1 });
    expect(body.categories).toEqual(["audio", "bags"]);
    expect(body.items.find((p: { id: number }) => p.id === 1)).toMatchObject({ name: "P1", sold30d: 4, stock: 5, published: true });
    expect(body.bestSellers).toEqual([{ name: "P3", units: 9 }, { name: "P1", units: 4 }]);
  });

  it("toggles published", async () => {
    await product(1);
    const agent = await loginAgent(app);
    expect((await agent.patch("/api/admin/products/1").send({ published: false }).expect(200)).body).toEqual({ id: 1, published: false });
    expect((await prisma.catalogProduct.findUniqueOrThrow({ where: { id: 1 } })).published).toBe(false);
    await agent.patch("/api/admin/products/99").send({ published: true }).expect(404);
    await agent.patch("/api/admin/products/1").send({ published: "yes" }).expect(400);
  });
});
