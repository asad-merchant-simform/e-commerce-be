import { z } from "zod";

const text = z.string().trim().min(1);

export const checkoutSchema = z.object({
  email: z.string().trim().email(),
  firstName: text,
  lastName: text,
  address: text,
  city: text,
  postal: text,
  delivery: z.enum(["standard", "express"]),
  card: z.string().trim().regex(/^\d{12}$/, "card must be 12 digits"),
  expiry: z.string().trim().regex(/^(0[1-9]|1[0-2])\s*\/\s*\d{2}$/, "expiry must be MM/YY"),
  cvc: z.string().trim().regex(/^\d{3}$/, "cvc must be 3 digits"),
  cardName: text,
});

export type CheckoutInput = z.infer<typeof checkoutSchema>;
export type ShippingInput = Omit<CheckoutInput, "card" | "expiry" | "cvc" | "cardName">;

export const orderIdParamsSchema = z.object({ id: z.coerce.number().int().positive().max(2147483647) });
