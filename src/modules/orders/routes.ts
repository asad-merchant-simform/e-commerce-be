import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { validate } from "../../middleware/validate.js";
import { orderIdParamsSchema } from "./schema.js";
import * as controller from "./controller.js";

export const ordersRouter = Router();

ordersRouter.use(requireAuth);
ordersRouter.get("/", controller.list);
ordersRouter.get("/:id", validate(orderIdParamsSchema, "params"), controller.detail);
