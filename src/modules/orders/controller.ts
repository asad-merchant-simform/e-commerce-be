import { asyncHandler } from "../../lib/asyncHandler.js";
import * as service from "./service.js";
import type { StatusPicker } from "./status.js";
import type { CheckoutInput } from "./schema.js";

export const makeCheckout = (pick?: StatusPicker) =>
  asyncHandler(async (req, res) => {
    // Card fields are validated by the schema and deliberately dropped here.
    const { email, firstName, lastName, address, city, postal, delivery } = req.body as CheckoutInput;
    const order = await service.checkout(req.userId!, { email, firstName, lastName, address, city, postal, delivery }, pick);
    res.status(201).json(order);
  });

export const list = asyncHandler(async (req, res) => {
  res.json(await service.listOrders(req.userId!));
});

export const detail = asyncHandler(async (req, res) => {
  res.json(await service.getOrder(req.userId!, Number(req.params.id)));
});
