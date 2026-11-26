import { z } from "zod";

const productId = z.coerce.number().int().positive();

export const productParamsSchema = z.object({ productId });

export const addItemSchema = z.object({
  productId: z.number().int().positive(),
  quantity: z.number().int().min(1).max(99),
});

export const setQuantitySchema = z.object({
  quantity: z.number().int().min(0).max(99),
});
