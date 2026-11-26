import { describe, it, expect } from "vitest";
import request from "supertest";
import express from "express";
import { z } from "zod";
import { createApp } from "./app.js";
import { validate } from "./middleware/validate.js";
import { errorHandler } from "./middleware/error.js";

describe("app", () => {
  it("GET /api/health -> 200 ok", async () => {
    const res = await request(createApp()).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
  });

  it("unknown route -> 404 NOT_FOUND", async () => {
    const res = await request(createApp()).get("/api/nope");
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
  });
});

describe("errorHandler", () => {
  it("hides unknown error messages (500)", async () => {
    const app = express();
    app.get("/boom", () => {
      throw new Error("secret db password");
    });
    app.use(errorHandler);
    const res = await request(app).get("/boom");
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe("INTERNAL_ERROR");
    expect(JSON.stringify(res.body)).not.toContain("secret");
  });
});

describe("validate", () => {
  it("bad body -> 400 VALIDATION_ERROR", async () => {
    const app = express();
    app.use(express.json());
    app.post("/x", validate(z.object({ a: z.string() }), "body"), (_req, res) => {
      res.json({ ok: true });
    });
    app.use(errorHandler);
    const res = await request(app).post("/x").send({ a: 1 });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });
});
