import { z } from "zod";

const INT32_MAX = 2147483647;
const productId = z.coerce.number().int().positive().max(INT32_MAX);

export const productParamsSchema = z.object({ productId });

export const addItemSchema = z.object({
  productId: z.number().int().positive().max(INT32_MAX),
  quantity: z.number().int().min(1).max(99),
});

// Quantity to ADD to the existing line; negative values subtract. Never 0 (a no-op).
export const adjustQuantitySchema = z.object({
  quantity: z.number().int().min(-99).max(99).refine((n) => n !== 0, "quantity must not be 0"),
});
