import type { EventType } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { defaultConfig, type SimulatorConfig } from "./config.js";
import { ensureCatalog, loadBuyable, restockSome, type SimProduct } from "./catalog.js";
import { createShoppers, loadShoppers, type Shopper } from "./shoppers.js";
import { advanceOrders, placeOrder, type Line } from "./orders.js";
import { chance, createLimiter, pick, randInt, rand, sleep } from "./util.js";

export type SimulatorState = "stopped" | "starting" | "running";

export type SimulatorStatus = {
  state: SimulatorState;
  shoppers: number;
  ordersPlaced: number;
  startedAt: string | null;
  lastError: string | null;
};

/** What the admin routes need from the simulator; tests substitute a fake. */
export type SimulatorControl = {
  start(): void;
  stop(): Promise<void>;
  touch(): void;
  status(): SimulatorStatus;
};

type PendingEvent = { type: EventType; userId: number; productId: number | null; createdAt: Date };

export function createSimulator(overrides: Partial<SimulatorConfig> = {}): SimulatorControl {
  const cfg: SimulatorConfig = { ...defaultConfig, ...overrides };
  const limit = createLimiter(cfg.dbConcurrency);

  let state: SimulatorState = "stopped";
  let abort: AbortController | null = null;
  let timers: NodeJS.Timeout[] = [];
  let loops: Promise<void>[] = [];
  let startedAt: Date | null = null;
  let lastError: string | null = null;
  let lastTouch = Date.now();
  let ordersPlaced = 0;
  let shoppers: Shopper[] = [];
  let buyable: SimProduct[] = [];
  let events: PendingEvent[] = [];
  let flushing: Promise<void> = Promise.resolve();
  let inflightTick: Promise<void> = Promise.resolve();
  let stopping: Promise<void> | null = null;

  const fail = (e: unknown) => {
    lastError = e instanceof Error ? e.message : String(e);
    console.error("[simulator]", lastError);
  };

  const emit = (type: EventType, userId: number, productId: number | null = null) =>
    events.push({ type, userId, productId, createdAt: new Date() });

  function flush(): Promise<void> {
    if (events.length === 0) return flushing;
    const batch = events;
    events = [];
    flushing = flushing.then(() => prisma.storeEvent.createMany({ data: batch }).then(() => undefined)).catch(fail);
    return flushing;
  }

  async function session(shopper: Shopper): Promise<void> {
    emit("VISIT", shopper.id);
    if (!chance(cfg.funnel.view) || buyable.length === 0) return;
    const viewed = Array.from({ length: randInt(1, 5) }, () => pick(buyable));
    emit("PRODUCT_VIEW", shopper.id, viewed[0]!.id);
    if (!chance(cfg.funnel.addToCart)) return;
    const lines: Line[] = [...new Map(viewed.slice(0, randInt(1, 3)).map((p) => [p.id, { product: p, quantity: randInt(1, 2) }])).values()];
    emit("ADD_TO_CART", shopper.id, lines[0]!.product.id);
    if (!chance(cfg.funnel.checkout)) return;
    emit("CHECKOUT_START", shopper.id);
    if (!chance(cfg.funnel.purchase)) return;
    if (await limit(() => placeOrder(shopper, lines))) ordersPlaced++;
  }

  async function shopperLoop(shopper: Shopper, signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      await sleep(rand(...cfg.thinkMs), signal);
      if (signal.aborted) return;
      try {
        await session(shopper);
      } catch (e) {
        fail(e);
      }
    }
  }

  function addShoppers(list: Shopper[], signal: AbortSignal) {
    shoppers.push(...list);
    for (const s of list) loops.push(shopperLoop(s, signal));
  }

  async function ramp(signal: AbortSignal): Promise<void> {
    const existing = await loadShoppers(cfg.maxShoppers);
    // Existing accounts come back in a staggered way so reruns don't send everyone at the same instant.
    addShoppers(existing, signal);
    const perSecond = Math.max(1, Math.ceil(cfg.targetShoppers / cfg.rampSeconds));
    while (!signal.aborted) {
      if (shoppers.length >= cfg.maxShoppers) return;
      // Reaching the target takes the ramp; beyond it only an occasional new customer signs up.
      const belowTarget = shoppers.length < cfg.targetShoppers;
      if (belowTarget || chance(0.1)) {
        const n = belowTarget ? Math.min(perSecond, cfg.targetShoppers - shoppers.length) : 1;
        addShoppers(await createShoppers(n), signal);
      }
      await sleep(1000, signal);
    }
  }

  async function tick(): Promise<void> {
    if (Date.now() - lastTouch > cfg.idleStopMs) {
      void stop();
      return;
    }
    try {
      await limit(advanceOrders);
      await limit(restockSome);
      buyable = await limit(loadBuyable);
    } catch (e) {
      fail(e);
    }
  }

  async function init(signal: AbortSignal): Promise<void> {
    try {
      await ensureCatalog();
      buyable = await loadBuyable();
      if (signal.aborted) return;
      state = "running";
      timers.push(setInterval(() => void (inflightTick = tick()), cfg.tickMs).unref(), setInterval(() => void flush(), cfg.flushMs).unref());
      loops.push(ramp(signal).catch(fail));
    } catch (e) {
      fail(e);
      if (!signal.aborted) void stop();
    }
  }

  function start(): void {
    lastTouch = Date.now();
    if (state !== "stopped") return;
    state = "starting";
    stopping = null;
    lastError = null;
    startedAt = new Date();
    ordersPlaced = 0;
    abort = new AbortController();
    void init(abort.signal);
  }

  /** Resolves once everything the simulator had in flight has finished, so nothing writes after it. */
  function stop(): Promise<void> {
    if (state === "stopped") return stopping ?? Promise.resolve();
    state = "stopped";
    abort?.abort();
    timers.forEach(clearInterval);
    timers = [];
    stopping = (async () => {
      await Promise.allSettled([...loops, inflightTick]);
      loops = [];
      shoppers = [];
      await flush();
    })();
    return stopping;
  }

  return {
    start,
    stop,
    touch: () => {
      lastTouch = Date.now();
    },
    status: () => ({
      state,
      shoppers: shoppers.length,
      ordersPlaced,
      startedAt: startedAt?.toISOString() ?? null,
      lastError,
    }),
  };
}

export const simulator = createSimulator();
