import type { OrderStatus, Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { AppError } from "../../lib/errors.js";
import { ORDER_STATUSES, type OrdersQuery } from "./schema.js";

export type AdminOrder = {
  id: string; // order number, e.g. VT-10033
  date: string; // ISO timestamp
  customer: string;
  items: number;
  total: number;
  delivery: "STANDARD" | "EXPRESS";
  status: OrderStatus;
};

export type AdminOrdersPage = {
  items: AdminOrder[];
  total: number;
  page: number;
  pageSize: number;
  /** Per-status tab counts for the current search (ignoring the status filter). */
  counts: Record<OrderStatus | "ALL", number>;
  /** Whole-store figures for the stat tiles. */
  stats: { orders: number; awaitingShipment: number; delivered: number; revenue: number };
};

const toAdminOrder = (o: Prisma.OrderGetPayload<{ include: { items: { select: { quantity: true } } } }>): AdminOrder => ({
  id: o.orderNumber,
  date: o.createdAt.toISOString(),
  customer: `${o.firstName} ${o.lastName}`,
  items: o.items.reduce((n, i) => n + i.quantity, 0),
  total: o.total.toNumber(),
  delivery: o.delivery,
  status: o.status,
});

export async function listOrders(q: OrdersQuery): Promise<AdminOrdersPage> {
  const search: Prisma.OrderWhereInput = q.q
    ? {
        OR: [
          { orderNumber: { contains: q.q, mode: "insensitive" } },
          { firstName: { contains: q.q, mode: "insensitive" } },
          { lastName: { contains: q.q, mode: "insensitive" } },
        ],
      }
    : {};
  const [rows, grouped, all, revenue] = await Promise.all([
    prisma.order.findMany({
      where: { ...search, ...(q.status && { status: q.status }) },
      orderBy: { id: "desc" },
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
      include: { items: { select: { quantity: true } } },
    }),
    prisma.order.groupBy({ by: ["status"], where: search, _count: { _all: true } }),
    prisma.order.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.order.aggregate({ where: { status: { not: "CANCELLED" } }, _sum: { total: true } }),
  ]);
  const tally = (g: typeof grouped) => new Map(g.map((r) => [r.status, r._count._all]));
  const searchCounts = tally(grouped);
  const allCounts = tally(all);
  const counts = { ALL: 0 } as AdminOrdersPage["counts"];
  for (const s of ORDER_STATUSES) {
    counts[s] = searchCounts.get(s) ?? 0;
    counts.ALL += counts[s];
  }
  const filteredTotal = q.status ? counts[q.status] : counts.ALL;
  return {
    items: rows.map(toAdminOrder),
    total: filteredTotal,
    page: q.page,
    pageSize: q.pageSize,
    counts,
    stats: {
      orders: [...allCounts.values()].reduce((n, v) => n + v, 0),
      awaitingShipment: (allCounts.get("PENDING") ?? 0) + (allCounts.get("IN_PROGRESS") ?? 0),
      delivered: allCounts.get("DELIVERED") ?? 0,
      revenue: revenue._sum.total?.toNumber() ?? 0,
    },
  };
}

export async function updateOrderStatus(orderNumber: string, status: OrderStatus): Promise<AdminOrder> {
  try {
    const o = await prisma.order.update({
      where: { orderNumber },
      data: { status },
      include: { items: { select: { quantity: true } } },
    });
    return toAdminOrder(o);
  } catch (e) {
    if ((e as { code?: string }).code === "P2025") throw new AppError(404, "ORDER_NOT_FOUND", "Order not found");
    throw e;
  }
}
