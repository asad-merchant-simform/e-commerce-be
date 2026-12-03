import { Router, type RequestHandler } from "express";
import { asyncHandler } from "../../lib/asyncHandler.js";
import { requireAuth } from "../../middleware/auth.js";
import { validate } from "../../middleware/validate.js";
import { loginSchema } from "../auth/schema.js";
import { loginLimiter } from "../auth/routes.js";
import { makeLogin } from "../auth/controller.js";
import { defaultConfig } from "../simulator/config.js";
import type { SimulatorControl } from "../simulator/simulator.js";
import { getFulfilment, getOverview } from "./overview.service.js";
import { listOrders, updateOrderStatus } from "./orders.service.js";
import { getProducts, setPublished } from "./products.service.js";
import {
  orderNumberParamsSchema,
  orderStatusBodySchema,
  ordersQuerySchema,
  overviewQuerySchema,
  productIdParamsSchema,
  productPatchBodySchema,
} from "./schema.js";

export function createAdminRouter(sim: SimulatorControl): Router {
  const admin = Router();

  // Any admin request counts as "the dashboard is open"; the simulator stops itself when these dry up.
  const heartbeat: RequestHandler = (_req, _res, next) => {
    sim.touch();
    next();
  };
  const guarded = [requireAuth, heartbeat];

  // Logging in through the admin route is what starts the simulator.
  admin.post("/auth/login", loginLimiter, validate(loginSchema, "body"), makeLogin(() => sim.start()));

  admin.get("/simulator", ...guarded, (_req, res) => {
    res.json(sim.status());
  });
  admin.post("/simulator/start", ...guarded, (_req, res) => {
    sim.start();
    res.status(202).json(sim.status());
  });
  admin.post("/simulator/stop", requireAuth, asyncHandler(async (_req, res) => {
    await sim.stop();
    res.json(sim.status());
  }));

  admin.get("/overview", ...guarded, validate(overviewQuerySchema, "query"), asyncHandler(async (req, res) => {
    res.json(await getOverview((req.query as unknown as { range: number }).range));
  }));
  admin.get("/fulfilment", ...guarded, asyncHandler(async (_req, res) => {
    res.json(await getFulfilment(defaultConfig.slaMs));
  }));

  admin.get("/orders", ...guarded, validate(ordersQuerySchema, "query"), asyncHandler(async (req, res) => {
    res.json(await listOrders(req.query as never));
  }));
  admin.patch(
    "/orders/:orderNumber/status",
    ...guarded,
    validate(orderNumberParamsSchema, "params"),
    validate(orderStatusBodySchema, "body"),
    asyncHandler(async (req, res) => {
      res.json(await updateOrderStatus(req.params.orderNumber!, (req.body as { status: never }).status));
    }),
  );

  admin.get("/products", ...guarded, asyncHandler(async (_req, res) => {
    res.json(await getProducts());
  }));
  admin.patch(
    "/products/:id",
    ...guarded,
    validate(productIdParamsSchema, "params"),
    validate(productPatchBodySchema, "body"),
    asyncHandler(async (req, res) => {
      res.json(await setPublished(Number(req.params.id), (req.body as { published: boolean }).published));
    }),
  );

  return admin;
}
