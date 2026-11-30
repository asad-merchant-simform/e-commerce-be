import { Router } from "express";
import { COUNTRIES } from "./data.js";

export const countriesRouter = Router();

countriesRouter.get("/", (_req, res) => {
  res.json(COUNTRIES);
});
