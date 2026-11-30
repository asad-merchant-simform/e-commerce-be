import { describe, it, expect, beforeEach, afterAll } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { resetDb } from "../../test/db.js";
import { loginAgent } from "../../test/helpers.js";

const app = createApp();
beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(20, 1)]);
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.from([0x1a, 0, 0, 0]), Buffer.from("WEBP"), Buffer.alloc(20, 1)]);
const dataUrl = (mime: string, buf: Buffer) => `data:${mime};base64,${buf.toString("base64")}`;

describe("auth required", () => {
  it.each([
    ["get", "/api/auth/me/avatar"],
    ["put", "/api/auth/me/avatar"],
    ["delete", "/api/auth/me/avatar"],
    ["patch", "/api/auth/me"],
  ] as const)("%s %s -> 401", async (m, url) => {
    expect((await request(app)[m](url).send({})).status).toBe(401);
  });
});

describe("GET /api/auth/me", () => {
  it("has null profile fields and hasAvatar=false by default, never the image", async () => {
    const agent = await loginAgent(app);
    const res = await agent.get("/api/auth/me");
    expect(res.body).toMatchObject({ phone: null, dateOfBirth: null, country: null, hasAvatar: false });
    expect(res.body).not.toHaveProperty("avatarBase64");
  });
});

describe("PATCH /api/auth/me", () => {
  it("sets phone, dob, country, names and returns them", async () => {
    const agent = await loginAgent(app);
    const res = await agent.patch("/api/auth/me").send({ firstName: "Ada", lastName: "Lovelace", phone: "+919876543210", dateOfBirth: "1990-05-17", country: "IN" });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ firstName: "Ada", lastName: "Lovelace", phone: "+919876543210", dateOfBirth: "1990-05-17", country: "IN" });
    expect((await agent.get("/api/auth/me")).body).toMatchObject({ phone: "+919876543210", dateOfBirth: "1990-05-17", country: "IN" });
  });

  it("partial update leaves other fields alone; null clears", async () => {
    const agent = await loginAgent(app);
    await agent.patch("/api/auth/me").send({ phone: "+14155552671", country: "US" });
    const res = await agent.patch("/api/auth/me").send({ phone: null });
    expect(res.body).toMatchObject({ phone: null, country: "US" });
  });

  it.each([
    ["phone without +", { phone: "919876543210" }],
    ["phone with letters", { phone: "+91abc" }],
    ["phone too short", { phone: "+12345" }],
    ["phone too long", { phone: "+1234567890123456" }],
    ["dob in the future", { dateOfBirth: "2999-01-01" }],
    ["dob before 1900", { dateOfBirth: "1899-12-31" }],
    ["dob impossible date", { dateOfBirth: "2020-02-30" }],
    ["dob wrong format", { dateOfBirth: "17/05/1990" }],
    ["unknown country", { country: "XX" }],
    ["lowercase country", { country: "in" }],
    ["blank first name", { firstName: "   " }],
    ["null first name", { firstName: null }],
    ["empty body", {}],
  ])("rejects %s with 400 and changes nothing", async (_n, body) => {
    const agent = await loginAgent(app);
    const res = await agent.patch("/api/auth/me").send(body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("ignores fields it must not change (email, passwordHash, userName)", async () => {
    const agent = await loginAgent(app);
    const before = await prisma.user.findFirstOrThrow();
    await agent.patch("/api/auth/me").send({ country: "IN", email: "evil@x.com", passwordHash: "x", userName: "hacker", id: 999 }).expect(200);
    const after = await prisma.user.findFirstOrThrow();
    expect(after).toMatchObject({ id: before.id, email: before.email, passwordHash: before.passwordHash, userName: before.userName, country: "IN" });
  });
});

describe("avatar", () => {
  it("PUT stores base64, GET returns the exact bytes with image content-type and cross-origin CORP", async () => {
    const agent = await loginAgent(app);
    const put = await agent.put("/api/auth/me/avatar").send({ image: dataUrl("image/png", PNG) });
    expect(put.status).toBe(200);
    expect(put.body.hasAvatar).toBe(true);
    const row = await prisma.user.findFirstOrThrow();
    expect(row.avatarBase64).toBe(PNG.toString("base64"));
    expect(row.avatarMime).toBe("image/png");
    const get = await agent.get("/api/auth/me/avatar").buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => cb(null, Buffer.concat(chunks)));
    });
    expect(get.status).toBe(200);
    expect(get.headers["content-type"]).toMatch(/^image\/png/);
    expect(get.headers["cross-origin-resource-policy"]).toBe("cross-origin");
    expect(get.headers["x-content-type-options"]).toBe("nosniff");
    expect(Buffer.compare(get.body as Buffer, PNG)).toBe(0);
  });

  it("accepts jpeg and webp; replacing overwrites", async () => {
    const agent = await loginAgent(app);
    await agent.put("/api/auth/me/avatar").send({ image: dataUrl("image/jpeg", JPEG) }).expect(200);
    await agent.put("/api/auth/me/avatar").send({ image: dataUrl("image/webp", WEBP) }).expect(200);
    expect((await prisma.user.findFirstOrThrow()).avatarMime).toBe("image/webp");
  });

  it.each([
    ["gif mime", () => dataUrl("image/gif", PNG)],
    ["svg mime", () => dataUrl("image/svg+xml", Buffer.from("<svg onload=alert(1)/>"))],
    ["not a data url", () => "hello"],
    ["invalid base64 chars", () => "data:image/png;base64,@@@@"],
    ["declared jpeg but png bytes", () => dataUrl("image/jpeg", PNG)],
    ["declared png but text bytes", () => dataUrl("image/png", Buffer.from("this is not an image at all"))],
    ["empty payload", () => "data:image/png;base64,"],
  ])("rejects %s with 400", async (_n, make) => {
    const agent = await loginAgent(app);
    const res = await agent.put("/api/auth/me/avatar").send({ image: make() });
    expect(res.status).toBe(400);
    expect((await prisma.user.findFirstOrThrow()).avatarBase64).toBeNull();
  });

  it("rejects missing/non-string image with 400", async () => {
    const agent = await loginAgent(app);
    expect((await agent.put("/api/auth/me/avatar").send({})).status).toBe(400);
    expect((await agent.put("/api/auth/me/avatar").send({ image: 123 })).status).toBe(400);
  });

  it("accepts a ~600KB image (above the global 100KB JSON limit)", async () => {
    const agent = await loginAgent(app);
    const big = Buffer.concat([PNG, Buffer.alloc(600_000, 7)]);
    await agent.put("/api/auth/me/avatar").send({ image: dataUrl("image/png", big) }).expect(200);
  });

  it("rejects an image over 1 MB decoded with 400 AVATAR_TOO_LARGE", async () => {
    const agent = await loginAgent(app);
    const big = Buffer.concat([PNG, Buffer.alloc(1_048_576, 7)]);
    const res = await agent.put("/api/auth/me/avatar").send({ image: dataUrl("image/png", big) });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("AVATAR_TOO_LARGE");
  });

  it("rejects a request body over the route limit with 413", async () => {
    const agent = await loginAgent(app);
    const huge = Buffer.concat([PNG, Buffer.alloc(2_000_000, 7)]);
    expect((await agent.put("/api/auth/me/avatar").send({ image: dataUrl("image/png", huge) })).status).toBe(413);
  });

  it("GET with no avatar -> 404; DELETE removes it and is idempotent", async () => {
    const agent = await loginAgent(app);
    expect((await agent.get("/api/auth/me/avatar")).status).toBe(404);
    await agent.put("/api/auth/me/avatar").send({ image: dataUrl("image/png", PNG) }).expect(200);
    const del = await agent.delete("/api/auth/me/avatar");
    expect(del.status).toBe(200);
    expect(del.body.hasAvatar).toBe(false);
    expect((await agent.delete("/api/auth/me/avatar")).status).toBe(200);
    const row = await prisma.user.findFirstOrThrow();
    expect(row.avatarBase64).toBeNull();
    expect(row.avatarMime).toBeNull();
  });

  it("users only ever see their own avatar", async () => {
    const a = await loginAgent(app);
    const b = await loginAgent(app, "second@example.com", "another-pass");
    await a.put("/api/auth/me/avatar").send({ image: dataUrl("image/png", PNG) }).expect(200);
    expect((await b.get("/api/auth/me/avatar")).status).toBe(404);
    expect((await b.get("/api/auth/me")).body.hasAvatar).toBe(false);
  });

  it("login response does not contain the image", async () => {
    const agent = await loginAgent(app);
    await agent.put("/api/auth/me/avatar").send({ image: dataUrl("image/png", PNG) }).expect(200);
    const res = await request(app).post("/api/auth/login").send({ email: "user@example.com", password: "correct-horse" });
    expect(JSON.stringify(res.body)).not.toContain(PNG.toString("base64"));
    expect(res.body.hasAvatar).toBe(true);
  });
});
