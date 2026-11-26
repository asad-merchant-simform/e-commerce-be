import { Router } from "express";
import { validate } from "../../middleware/validate.js";
import { idParamsSchema, listQuerySchema } from "./schema.js";
import * as controller from "./controller.js";

export const productsRouter = Router();

// /front-page must be registered before /:id
productsRouter.get("/front-page", controller.frontPage);
productsRouter.get("/", validate(listQuerySchema, "query"), controller.list);
productsRouter.get("/:id", validate(idParamsSchema, "params"), controller.detail);
