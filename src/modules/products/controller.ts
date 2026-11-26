import { asyncHandler } from "../../lib/asyncHandler.js";
import * as service from "./service.js";
import type { ListQuery } from "./schema.js";

export const frontPage = asyncHandler(async (_req, res) => {
  res.json(await service.getFrontPage());
});

export const list = asyncHandler(async (req, res) => {
  res.json(await service.listAll(req.query as unknown as ListQuery));
});

export const detail = asyncHandler(async (req, res) => {
  res.json(await service.getById(Number(req.params.id)));
});
