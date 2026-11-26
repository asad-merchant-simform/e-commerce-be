import { z } from "zod";

export const listQuerySchema = z.object({
  category: z.enum(["all", "groceries", "smartphones"]).default("all"),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  skip: z.coerce.number().int().min(0).default(0),
});

export const idParamsSchema = z.object({
  id: z.coerce.number().int().positive().max(2147483647),
});

export type ListQuery = z.infer<typeof listQuerySchema>;
