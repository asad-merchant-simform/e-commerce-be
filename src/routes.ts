import { Router } from "express";
import { productsRouter } from "./modules/products/routes.js";
import { cartRouter } from "./modules/cart/routes.js";
import { authRouter } from "./modules/auth/routes.js";

export const apiRouter = Router();

apiRouter.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

apiRouter.use("/products", productsRouter);
apiRouter.use("/auth", authRouter);
apiRouter.use("/cart", cartRouter);
