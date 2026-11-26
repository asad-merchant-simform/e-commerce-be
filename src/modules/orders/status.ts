import type { OrderStatus } from "@prisma/client";

export type StatusPicker = () => OrderStatus;

const WEIGHTS: [OrderStatus, number][] = [
  ["PENDING", 15],
  ["IN_PROGRESS", 30],
  ["SHIPPED", 25],
  ["DELIVERED", 25],
  ["CANCELLED", 5],
];
const TOTAL = WEIGHTS.reduce((n, [, w]) => n + w, 0);

export const pickRandomStatus: StatusPicker = () => {
  let r = Math.random() * TOTAL;
  for (const [status, weight] of WEIGHTS) {
    if ((r -= weight) < 0) return status;
  }
  return "PENDING";
};
