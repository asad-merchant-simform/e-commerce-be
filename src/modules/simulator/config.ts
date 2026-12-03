export type SimulatorConfig = {
  /** Shoppers registered during ramp-up. */
  targetShoppers: number;
  /** Hard cap; after ramp-up new sign-ups trickle in until this many exist. */
  maxShoppers: number;
  /** Seconds over which the initial pool signs up. */
  rampSeconds: number;
  /** Pause between a shopper's sessions, in ms. */
  thinkMs: [min: number, max: number];
  /** Max concurrent DB-writing operations (keep at or below the Prisma pool size). */
  dbConcurrency: number;
  /** Stop on our own after this long without an admin request. */
  idleStopMs: number;
  /** An order still Pending/In progress after this long counts as delayed. */
  slaMs: number;
  /** How often orders are advanced and products restocked. */
  tickMs: number;
  /** How often buffered funnel events are written. */
  flushMs: number;
  /** Funnel step probabilities (from the Overview design). */
  funnel: { view: number; addToCart: number; checkout: number; purchase: number };
};

export const SYNTHETIC_EMAIL_DOMAIN = "sim.vanta.test";

export const defaultConfig: SimulatorConfig = {
  targetShoppers: 450,
  maxShoppers: 500,
  rampSeconds: 90,
  thinkMs: [10_000, 60_000],
  dbConcurrency: 8,
  idleStopMs: 5 * 60_000,
  slaMs: 5 * 60_000,
  tickMs: 2_000,
  flushMs: 1_000,
  funnel: { view: 0.6, addToCart: 0.33, checkout: 0.58, purchase: 0.62 },
};
