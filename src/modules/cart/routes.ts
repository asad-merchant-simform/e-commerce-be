import { Router } from "express";
import { requireAuth } from "../../middleware/auth.js";
import { validate } from "../../middleware/validate.js";
import { addItemSchema, productParamsSchema, adjustQuantitySchema } from "./schema.js";
import * as controller from "./controller.js";

export const cartRouter = Router();

cartRouter.use(requireAuth);
cartRouter.get("/", controller.get);
cartRouter.post("/items", validate(addItemSchema, "body"), controller.add);
cartRouter.patch("/items/:productId", validate(productParamsSchema, "params"), validate(adjustQuantitySchema, "body"), controller.adjust);
cartRouter.delete("/items/:productId", validate(productParamsSchema, "params"), controller.remove);
