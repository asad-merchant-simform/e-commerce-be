import { Router } from "express";
import { productsRouter } from "./modules/products/routes.js";
import { cartRouter } from "./modules/cart/routes.js";
import { authRouter } from "./modules/auth/routes.js";
import { countriesRouter } from "./modules/countries/routes.js";
import { ordersRouter } from "./modules/orders/routes.js";
import { makeCheckout } from "./modules/orders/controller.js";
import { checkoutSchema } from "./modules/orders/schema.js";
import { requireAuth } from "./middleware/auth.js";
import { validate } from "./middleware/validate.js";
import { createAdminRouter } from "./modules/admin/routes.js";
import { simulator, type SimulatorControl } from "./modules/simulator/simulator.js";
import type { StatusPicker } from "./modules/orders/status.js";

export type AppOptions = { pickStatus?: StatusPicker; simulator?: SimulatorControl };

export function createApiRouter(opts: AppOptions = {}): Router {
  const api = Router();
  api.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });
  api.use("/products", productsRouter);
  api.use("/auth", authRouter);
  api.use("/countries", countriesRouter);
  // Checkout is registered before the cart router so it shares the cart URL space without cart depending on orders.
  api.post("/cart/checkout", requireAuth, validate(checkoutSchema, "body"), makeCheckout(opts.pickStatus));
  api.use("/cart", cartRouter);
  api.use("/orders", ordersRouter);
  api.use("/admin", createAdminRouter(opts.simulator ?? simulator));
  return api;
}
