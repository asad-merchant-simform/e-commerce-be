import type { OrderStatus } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { DAY_MS, dayKey, dayLabel, startOfUtcDay } from "./dates.js";
import { SYNTHETIC_EMAIL_DOMAIN } from "../simulator/config.js";
import { ORDER_STATUSES } from "./schema.js";

export const LOW_STOCK_MAX = 10;

export type Kpi = {
  label: string;
  value: number;
  format: "currency" | "currency2" | "number";
  /** null when the previous period has no data, so the UI can show "—" instead of a meaningless percentage. */
  deltaPct: number | null;
  spark: number[];
};

export type OverviewData = {
  kpis: Kpi[];
  revenue: { date: string; current: number; previous: number }[];
  statusBreakdown: { status: OrderStatus; count: number }[];
  categorySales: { category: string; amount: number }[];
  funnel: { stage: string; value: number; pctOfPrevious?: number }[];
  attention: { orders: number; low: number; out: number };
};

type DayRow = { day: Date; orders: number; paid: number; revenue: number };
type CountRow = { day: Date; n: number };

const delta = (cur: number, prev: number) => (prev === 0 ? null : Number(((cur / prev - 1) * 100).toFixed(1)));
const sum = (a: number[]) => a.reduce((n, v) => n + v, 0);
const round2 = (n: number) => Math.round(n * 100) / 100;

export async function getOverview(range: number, now = Date.now()): Promise<OverviewData> {
  const end = new Date(startOfUtcDay(now) + DAY_MS);
  const curStart = new Date(end.getTime() - range * DAY_MS);
  const prevStart = new Date(curStart.getTime() - range * DAY_MS);

  const [orderDays, userDays, statusRows, categoryRows, funnelRows, purchased, awaiting, low, out] = await Promise.all([
    prisma.$queryRaw<DayRow[]>`
      SELECT date_trunc('day', "createdAt") AS day,
             count(*)::int AS orders,
             (count(*) FILTER (WHERE status <> 'CANCELLED'))::int AS paid,
             COALESCE(sum(total) FILTER (WHERE status <> 'CANCELLED'), 0)::float8 AS revenue
      FROM "Order" WHERE "createdAt" >= ${prevStart} AND "createdAt" < ${end} GROUP BY 1`,
    prisma.$queryRaw<CountRow[]>`
      SELECT date_trunc('day', "createdAt") AS day, count(*)::int AS n
      FROM "User" WHERE "createdAt" >= ${prevStart} AND "createdAt" < ${end} GROUP BY 1`,
    prisma.order.groupBy({ by: ["status"], where: { createdAt: { gte: curStart, lt: end } }, _count: { _all: true } }),
    prisma.$queryRaw<{ category: string; amount: number }[]>`
      SELECT p.category, sum(i.price * i.quantity)::float8 AS amount
      FROM "OrderItem" i
      JOIN "Order" o ON o.id = i."orderId" AND o.status <> 'CANCELLED' AND o."createdAt" >= ${curStart} AND o."createdAt" < ${end}
      JOIN "CatalogProduct" p ON p.id = i."productId"
      GROUP BY p.category ORDER BY amount DESC LIMIT 4`,
    prisma.storeEvent.groupBy({ by: ["type"], where: { createdAt: { gte: curStart, lt: end } }, _count: { _all: true } }),
    // The funnel is simulator-driven (the storefront records no visits), so "Purchased" counts only simulated shoppers' orders.
    prisma.order.count({
      where: { createdAt: { gte: curStart, lt: end }, user: { email: { endsWith: `@${SYNTHETIC_EMAIL_DOMAIN}` } } },
    }),
    prisma.order.count({ where: { status: { in: ["PENDING", "IN_PROGRESS"] } } }),
    prisma.catalogProduct.count({ where: { published: true, stock: { gt: 0, lte: LOW_STOCK_MAX } } }),
    prisma.catalogProduct.count({ where: { published: true, stock: 0 } }),
  ]);

  const orderByDay = new Map(orderDays.map((r) => [dayKey(r.day), r]));
  const userByDay = new Map(userDays.map((r) => [dayKey(r.day), r.n]));
  const days = Array.from({ length: range }, (_, i) => curStart.getTime() + i * DAY_MS);
  const at = (t: number) => ({ cur: orderByDay.get(dayKey(t)), prev: orderByDay.get(dayKey(t - range * DAY_MS)) });

  const curRevenue = days.map((t) => round2(at(t).cur?.revenue ?? 0));
  const prevRevenue = days.map((t) => round2(at(t).prev?.revenue ?? 0));
  const curOrders = days.map((t) => at(t).cur?.orders ?? 0);
  const prevOrders = days.map((t) => at(t).prev?.orders ?? 0);
  const curPaid = days.map((t) => at(t).cur?.paid ?? 0);
  const prevPaid = days.map((t) => at(t).prev?.paid ?? 0);
  const curUsers = days.map((t) => userByDay.get(dayKey(t)) ?? 0);
  const prevUsers = days.map((t) => userByDay.get(dayKey(t - range * DAY_MS)) ?? 0);

  const aov = (rev: number, paid: number) => (paid === 0 ? 0 : round2(rev / paid));
  const sparkN = Math.min(14, range);
  const tail = (a: number[]) => a.slice(a.length - sparkN);
  const dailyAov = curRevenue.map((r, i) => aov(r, curPaid[i]!));

  const revenue = sum(curRevenue);
  const prevRev = sum(prevRevenue);
  const orders = sum(curOrders);
  const avg = aov(revenue, sum(curPaid));
  const prevAvg = aov(prevRev, sum(prevPaid));
  const customers = sum(curUsers);

  const statusCount = new Map(statusRows.map((r) => [r.status, r._count._all]));
  const eventCount = new Map(funnelRows.map((r) => [r.type, r._count._all]));
  const stages: [string, number][] = [
    ["Visitors", eventCount.get("VISIT") ?? 0],
    ["Product views", eventCount.get("PRODUCT_VIEW") ?? 0],
    ["Added to cart", eventCount.get("ADD_TO_CART") ?? 0],
    ["Checkout started", eventCount.get("CHECKOUT_START") ?? 0],
    ["Purchased", purchased],
  ];

  return {
    kpis: [
      { label: "Revenue", value: round2(revenue), format: "currency", deltaPct: delta(revenue, prevRev), spark: tail(curRevenue) },
      { label: "Orders", value: orders, format: "number", deltaPct: delta(orders, sum(prevOrders)), spark: tail(curOrders) },
      { label: "Average order value", value: avg, format: "currency2", deltaPct: delta(avg, prevAvg), spark: tail(dailyAov) },
      { label: "New customers", value: customers, format: "number", deltaPct: delta(customers, sum(prevUsers)), spark: tail(curUsers) },
    ],
    revenue: days.map((t, i) => ({ date: dayLabel(t), current: curRevenue[i]!, previous: prevRevenue[i]! })),
    statusBreakdown: ORDER_STATUSES.map((status) => ({ status, count: statusCount.get(status) ?? 0 })),
    categorySales: categoryRows.map((r) => ({ category: r.category, amount: round2(r.amount) })),
    funnel: stages.map(([stage, value], i) => ({
      stage,
      value,
      ...(i > 0 && stages[i - 1]![1] > 0 && { pctOfPrevious: Math.round((value / stages[i - 1]![1]) * 100) }),
    })),
    attention: { orders: awaiting, low, out },
  };
}

/** One entry per day for the last 30 days (UTC). */
export async function getFulfilment(slaMs: number, now = Date.now()): Promise<{ date: string; state: "on-time" | "delayed" | "none" }[]> {
  const end = new Date(startOfUtcDay(now) + DAY_MS);
  const start = new Date(end.getTime() - 30 * DAY_MS);
  const cutoff = new Date(now - slaMs);
  const rows = await prisma.$queryRaw<{ day: Date; total: number; late: number }[]>`
    SELECT date_trunc('day', "createdAt") AS day,
           count(*)::int AS total,
           (count(*) FILTER (WHERE status IN ('PENDING','IN_PROGRESS') AND "createdAt" < ${cutoff}))::int AS late
    FROM "Order" WHERE "createdAt" >= ${start} AND "createdAt" < ${end} GROUP BY 1`;
  const byDay = new Map(rows.map((r) => [dayKey(r.day), r]));
  return Array.from({ length: 30 }, (_, i) => {
    const t = start.getTime() + i * DAY_MS;
    const r = byDay.get(dayKey(t));
    return { date: dayLabel(t), state: !r ? "none" : r.late > 0 ? "delayed" : "on-time" };
  });
}
