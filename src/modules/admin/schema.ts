import { z } from "zod";

export const ORDER_STATUSES = ["PENDING", "IN_PROGRESS", "SHIPPED", "DELIVERED", "CANCELLED"] as const;

export const overviewQuerySchema = z.object({
  range: z.enum(["7", "30", "90"]).default("30").transform(Number),
});

export const ordersQuerySchema = z.object({
  status: z.enum(ORDER_STATUSES).optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type OrdersQuery = z.infer<typeof ordersQuerySchema>;

export const orderNumberParamsSchema = z.object({ orderNumber: z.string().regex(/^VT-\d+$/) });
export const orderStatusBodySchema = z.object({ status: z.enum(ORDER_STATUSES) });

export const productIdParamsSchema = z.object({ id: z.coerce.number().int().positive().max(2147483647) });
export const productPatchBodySchema = z.object({ published: z.boolean() });
