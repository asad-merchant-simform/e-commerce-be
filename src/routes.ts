import { Router } from "express";
import { productsRouter } from "./modules/products/routes.js";

export const apiRouter = Router();

apiRouter.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

apiRouter.use("/products", productsRouter);
