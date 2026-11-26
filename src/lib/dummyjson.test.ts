import { describe, it, expect, vi, afterEach } from "vitest";
import { getProduct, listProducts, getProductsByIds } from "./dummyjson.js";
import { AppError } from "./errors.js";

const BASE = "https://dummyjson.com";
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

afterEach(() => vi.unstubAllGlobals());

function stubFetch(impl: (url: string, init?: RequestInit) => Promise<Response>) {
  const fn = vi.fn(impl);
  vi.stubGlobal("fetch", fn);
  return fn;
}

describe("dummyjson client", () => {
  it("listProducts without category hits /products", async () => {
    const f = stubFetch(async () => json({ products: [], total: 0, skip: 0, limit: 10 }));
    await listProducts({ limit: 10, skip: 0 });
    expect(f.mock.calls[0][0]).toBe(`${BASE}/products?limit=10&skip=0`);
  });

  it("listProducts category=all hits /products", async () => {
    const f = stubFetch(async () => json({ products: [], total: 0, skip: 0, limit: 10 }));
    await listProducts({ category: "all", limit: 10, skip: 5 });
    expect(f.mock.calls[0][0]).toBe(`${BASE}/products?limit=10&skip=5`);
  });

  it("listProducts with category hits /products/category/{c}", async () => {
    const f = stubFetch(async () => json({ products: [], total: 0, skip: 0, limit: 1 }));
    await listProducts({ category: "mens-watches", limit: 1, skip: 0 });
    expect(f.mock.calls[0][0]).toBe(`${BASE}/products/category/mens-watches?limit=1&skip=0`);
  });

  it("getProduct upstream 404 -> AppError 404", async () => {
    stubFetch(async () => json({ message: "nope" }, 404));
    await expect(getProduct(999)).rejects.toMatchObject({ status: 404, code: "PRODUCT_NOT_FOUND" });
  });

  it("upstream 500 -> AppError 502 without leaking upstream text", async () => {
    stubFetch(async () => json({ message: "internal stacktrace" }, 500));
    const err = await getProduct(1).catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err.status).toBe(502);
    expect(err.message).not.toContain("stacktrace");
  });

  it("network failure / abort -> 502", async () => {
    stubFetch(async () => {
      throw new DOMException("aborted", "TimeoutError");
    });
    await expect(getProduct(1)).rejects.toMatchObject({ status: 502, code: "UPSTREAM_ERROR" });
  });

  it("passes an AbortSignal (5s timeout)", async () => {
    const f = stubFetch(async () => json({ id: 1 }));
    await getProduct(1);
    expect(f.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it("getProductsByIds maps 404 to null and others to product", async () => {
    stubFetch(async (url) => (url.endsWith("/2") ? json({}, 404) : json({ id: Number(url.split("/").pop()), title: "t" })));
    const map = await getProductsByIds([1, 2]);
    expect(map.get(1)).toMatchObject({ id: 1 });
    expect(map.get(2)).toBeNull();
  });

  it("getProductsByIds propagates non-404 errors", async () => {
    stubFetch(async () => json({}, 500));
    await expect(getProductsByIds([1])).rejects.toMatchObject({ status: 502 });
  });
});
