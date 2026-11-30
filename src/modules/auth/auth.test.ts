import { describe, it, expect, beforeEach, afterAll } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import { createApp } from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { resetDb } from "../../test/db.js";
import { seedUser } from "../../../prisma/seed.js";
import { env } from "../../config/env.js";

const app = createApp();
const EMAIL = "user@example.com";
const PW = "correct-horse";

beforeEach(async () => {
  await resetDb();
  await seedUser(prisma, EMAIL, PW, { firstName: "Ada", lastName: "Lovelace" });
});
afterAll(() => prisma.$disconnect());

const login = (body: object = { email: EMAIL, password: PW }) => request(app).post("/api/auth/login").send(body);

describe("POST /api/auth/login", () => {
  it("success sets httpOnly cookie and returns user", async () => {
    const res = await login();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ userId: expect.any(Number), userName: "user", firstName: "Ada", lastName: "Lovelace", email: EMAIL, phone: null, dateOfBirth: null, country: null, hasAvatar: false });
    const cookie = (res.headers["set-cookie"] as unknown as string[])[0];
    expect(cookie).toMatch(/^token=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
  });

  it("wrong password and unknown email give identical 401", async () => {
    const a = await login({ email: EMAIL, password: "nope" });
    const b = await login({ email: "ghost@example.com", password: "nope" });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.body).toEqual(b.body);
    expect(a.body.error.code).toBe("INVALID_CREDENTIALS");
  });

  it("invalid email format -> 400", async () => {
    expect((await login({ email: "not-an-email", password: "x" })).status).toBe(400);
  });

  it("missing password -> 400", async () => {
    expect((await login({ email: EMAIL })).status).toBe(400);
  });
});

describe("GET /api/auth/me", () => {
  it("with cookie -> 200 user", async () => {
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ email: EMAIL, password: PW }).expect(200);
    const res = await agent.get("/api/auth/me");
    expect(res.status).toBe(200);
    expect(res.body.email).toBe(EMAIL);
    expect(res.body).toMatchObject({ firstName: "Ada", lastName: "Lovelace" });
  });

  it("no cookie -> 401", async () => {
    expect((await request(app).get("/api/auth/me")).status).toBe(401);
  });

  it("garbage token -> 401", async () => {
    expect((await request(app).get("/api/auth/me").set("Cookie", "token=garbage")).status).toBe(401);
  });

  it("token signed with another secret -> 401", async () => {
    const t = jwt.sign({ sub: "1" }, "some-other-secret-some-other-secret");
    expect((await request(app).get("/api/auth/me").set("Cookie", `token=${t}`)).status).toBe(401);
  });

  it("expired token -> 401", async () => {
    const t = jwt.sign({ sub: "1" }, env.JWT_SECRET, { expiresIn: -10 });
    expect((await request(app).get("/api/auth/me").set("Cookie", `token=${t}`)).status).toBe(401);
  });

  it("valid token for a deleted user -> 401", async () => {
    const t = jwt.sign({ sub: "99999" }, env.JWT_SECRET);
    expect((await request(app).get("/api/auth/me").set("Cookie", `token=${t}`)).status).toBe(401);
  });
});

describe("POST /api/auth/logout", () => {
  it("clears cookie; unauthenticated logout -> 401", async () => {
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ email: EMAIL, password: PW }).expect(200);
    const out = await agent.post("/api/auth/logout");
    expect(out.status).toBe(200);
    expect((out.headers["set-cookie"] as unknown as string[])[0]).toMatch(/^token=;/);
    expect((await agent.get("/api/auth/me")).status).toBe(401);
    expect((await request(app).post("/api/auth/logout")).status).toBe(401);
  });
});

describe("login rate limit", () => {
  it("11th rapid login -> 429", async () => {
    process.env.ENABLE_LOGIN_LIMIT = "1";
    try {
      let last = 0;
      for (let i = 0; i < 11; i++) last = (await login({ email: EMAIL, password: "bad" })).status;
      expect(last).toBe(429);
    } finally {
      delete process.env.ENABLE_LOGIN_LIMIT;
    }
  });
});
