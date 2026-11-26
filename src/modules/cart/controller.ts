import { asyncHandler } from "../../lib/asyncHandler.js";
import * as service from "./service.js";

export const get = asyncHandler(async (req, res) => {
  res.json(await service.getCart(req.userId!));
});

export const add = asyncHandler(async (req, res) => {
  const { productId, quantity } = req.body as { productId: number; quantity: number };
  res.json(await service.addItem(req.userId!, productId, quantity));
});

export const setQuantity = asyncHandler(async (req, res) => {
  const { productId } = req.params as unknown as { productId: number };
  res.json(await service.setQuantity(req.userId!, productId, (req.body as { quantity: number }).quantity));
});

export const remove = asyncHandler(async (req, res) => {
  const { productId } = req.params as unknown as { productId: number };
  res.json(await service.removeItem(req.userId!, productId));
});
