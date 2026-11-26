import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";
import { AppError } from "../../lib/errors.js";

vi.mock("../../lib/dummyjson.js", () => ({
  listProducts: vi.fn(),
  getProduct: vi.fn(),
}));

import * as dj from "../../lib/dummyjson.js";
import { createApp } from "../../app.js";

const list = (n = 1) => ({ products: Array.from({ length: n }, (_, i) => ({ id: i + 1 })), total: n, skip: 0, limit: n });
const app = createApp();

beforeEach(() => {
  vi.mocked(dj.listProducts).mockReset().mockResolvedValue(list() as never);
  vi.mocked(dj.getProduct).mockReset().mockResolvedValue({ id: 1, title: "x" } as never);
});

describe("GET /api/products/front-page", () => {
  it("returns 4 keys, one upstream call per category with limit 1", async () => {
    const res = await request(app).get("/api/products/front-page");
    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(["beauty", "groceries", "smartphones", "watches"]);
    const calls = vi.mocked(dj.listProducts).mock.calls.map((c) => c[0]);
    expect(calls).toHaveLength(4);
    expect(calls.map((c) => c.category).sort()).toEqual(["beauty", "groceries", "mens-watches", "smartphones"]);
    expect(calls.every((c) => c.limit === 1 && c.skip === 0)).toBe(true);
  });
});

describe("GET /api/products", () => {
  it("defaults to category all, limit 10, skip 0", async () => {
    await request(app).get("/api/products").expect(200);
    expect(dj.listProducts).toHaveBeenCalledWith({ category: "all", limit: 10, skip: 0 });
  });

  it("passes category and skip through", async () => {
    await request(app).get("/api/products?category=groceries&skip=10").expect(200);
    expect(dj.listProducts).toHaveBeenCalledWith({ category: "groceries", limit: 10, skip: 10 });
  });

  it.each(["limit=-5", "limit=100000", "limit=0", "skip=abc", "skip=-1", "category=toys", "limit=1.5"])(
    "rejects %s with 400",
    async (qs) => {
      const res = await request(app).get(`/api/products?${qs}`);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
      expect(dj.listProducts).not.toHaveBeenCalled();
    },
  );

  it("upstream failure -> 502", async () => {
    vi.mocked(dj.listProducts).mockRejectedValue(new AppError(502, "UPSTREAM_ERROR", "Product service unavailable"));
    await request(app).get("/api/products").expect(502);
  });
});

describe("GET /api/products/:id", () => {
  it("200 for valid id", async () => {
    const res = await request(app).get("/api/products/1");
    expect(res.status).toBe(200);
    expect(dj.getProduct).toHaveBeenCalledWith(1);
  });

  it.each(["abc", "0", "-1", "1.5"])("400 for id %s without calling upstream", async (id) => {
    await request(app).get(`/api/products/${id}`).expect(400);
    expect(dj.getProduct).not.toHaveBeenCalled();
  });

  it("upstream 404 -> 404", async () => {
    vi.mocked(dj.getProduct).mockRejectedValue(new AppError(404, "PRODUCT_NOT_FOUND", "Product not found"));
    await request(app).get("/api/products/999").expect(404);
  });
});
