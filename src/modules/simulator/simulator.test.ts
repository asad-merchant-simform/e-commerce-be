import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";

vi.mock("../../lib/dummyjson.js", () => ({
  getProduct: vi.fn(),
  getProductsByIds: vi.fn(),
  listProducts: vi.fn(),
}));

import * as dj from "../../lib/dummyjson.js";
import { prisma } from "../../lib/prisma.js";
import { resetDb } from "../../test/db.js";
import { createSimulator } from "./simulator.js";
import { cleanSimulatorData } from "../../../prisma/sim-clean.js";

const CATALOG = Array.from({ length: 12 }, (_, i) => ({
  id: i + 1, title: `Item ${i + 1}`, description: "", category: i % 2 ? "audio" : "bags", price: 10 + i, thumbnail: "t",
}));

// Everything runs on a fast clock so a 1.5s run covers ramp-up, sessions, ticks and flushes.
const FAST = {
  targetShoppers: 30, maxShoppers: 30, rampSeconds: 1, thinkMs: [20, 60] as [number, number],
  tickMs: 100, flushMs: 100, dbConcurrency: 4, idleStopMs: 60_000,
  funnel: { view: 1, addToCart: 1, checkout: 1, purchase: 1 },
};

beforeEach(async () => {
  await resetDb();
  vi.mocked(dj.listProducts).mockReset().mockResolvedValue({ products: CATALOG, total: 12, skip: 0, limit: 0 } as never);
});
afterAll(() => prisma.$disconnect());

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("simulator", () => {
  it("ramps up shoppers, places orders, records funnel events and never oversells", async () => {
    const sim = createSimulator(FAST);
    sim.start();
    await wait(1800);
    await sim.stop();

    const status = sim.status();
    expect(status.state).toBe("stopped");
    expect(status.lastError).toBeNull();
    expect(await prisma.user.count({ where: { email: { endsWith: "@sim.vanta.test" } } })).toBe(30);
    expect(await prisma.cart.count()).toBe(30);
    expect(await prisma.catalogProduct.count()).toBe(12);
    expect(await prisma.catalogProduct.count({ where: { stock: { lt: 0 } } })).toBe(0);

    const orders = await prisma.order.count();
    expect(orders).toBeGreaterThan(0);
    expect(orders).toBe(status.ordersPlaced);
    const events = await prisma.storeEvent.groupBy({ by: ["type"], _count: { _all: true } });
    const n = (t: string) => events.find((e) => e.type === t)?._count._all ?? 0;
    expect(n("VISIT")).toBeGreaterThanOrEqual(orders);
    expect(n("CHECKOUT_START")).toBeGreaterThanOrEqual(orders);
    // Orders were stored with real totals and start Pending (the ticker advances them afterwards).
    const o = await prisma.order.findFirstOrThrow({ include: { items: true } });
    expect(o.orderNumber).toMatch(/^VT-\d+$/);
    expect(o.items.length).toBeGreaterThan(0);
    expect(o.total.toNumber()).toBeGreaterThan(0);
  });

  it("is idempotent to start twice and reuses existing shoppers on the next run", async () => {
    const sim = createSimulator({ ...FAST, targetShoppers: 10, maxShoppers: 10 });
    sim.start();
    sim.start();
    await wait(1300);
    await sim.stop();
    expect(await prisma.user.count()).toBe(10);

    sim.start();
    await wait(400);
    await sim.stop();
    expect(await prisma.user.count()).toBe(10);
  });

  it("stops itself after the dashboard goes quiet", async () => {
    const sim = createSimulator({ ...FAST, idleStopMs: 300 });
    sim.start();
    await wait(1200);
    expect(sim.status().state).toBe("stopped");
    await sim.stop(); // waits for in-flight work
  });

  it("advances order status over time", async () => {
    const sim = createSimulator({ ...FAST, tickMs: 50, thinkMs: [10, 20] });
    sim.start();
    await wait(2500);
    await sim.stop();
    const grouped = await prisma.order.groupBy({ by: ["status"], _count: { _all: true } });
    const moved = grouped.filter((g) => g.status !== "PENDING").reduce((n, g) => n + g._count._all, 0);
    expect(moved).toBeGreaterThan(0);
  });

  it("reports a failed catalog load and stays stopped", async () => {
    vi.mocked(dj.listProducts).mockRejectedValue(new Error("upstream down"));
    const sim = createSimulator(FAST);
    sim.start();
    await wait(200);
    expect(sim.status().state).toBe("stopped");
    expect(sim.status().lastError).toContain("upstream down");
    await sim.stop();
  });

  it("cleanup removes simulator data but leaves real users and their orders alone", async () => {
    const real = await prisma.user.create({ data: { email: "real@example.com", userName: "real", firstName: "R", lastName: "U", passwordHash: "x" } });
    await prisma.order.create({
      data: { orderNumber: "VT-1", userId: real.id, status: "DELIVERED", subtotal: 1, shippingCharge: 0, tax: 0, total: 1, delivery: "STANDARD", email: "real@example.com", firstName: "R", lastName: "U", address: "a", city: "c", postal: "p" },
    });
    const sim = createSimulator(FAST);
    sim.start();
    await wait(1500);
    await sim.stop();

    const removed = await cleanSimulatorData(prisma);
    expect(removed.users).toBe(30);
    expect(await prisma.user.count()).toBe(1);
    expect(await prisma.order.count()).toBe(1);
    expect(await prisma.storeEvent.count()).toBe(0);
    expect(await prisma.catalogProduct.count()).toBe(0);
  });
});
