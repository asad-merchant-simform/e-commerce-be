import { AppError } from "./errors.js";
import type { Product, ProductList } from "./dummyjson.types.js";

export type { Product, ProductList };

const BASE_URL = "https://dummyjson.com";
const TIMEOUT_MS = 5000;

const upstreamError = () => new AppError(502, "UPSTREAM_ERROR", "Product service unavailable");

async function request<T>(path: string, notFound?: AppError): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw upstreamError();
  }
  if (res.status === 404 && notFound) throw notFound;
  if (!res.ok) throw upstreamError();
  try {
    return (await res.json()) as T;
  } catch {
    throw upstreamError();
  }
}

export function getProduct(id: number): Promise<Product> {
  return request<Product>(`/products/${id}`, new AppError(404, "PRODUCT_NOT_FOUND", "Product not found"));
}

export function listProducts(opts: { category?: string; limit: number; skip: number }): Promise<ProductList> {
  const base = !opts.category || opts.category === "all" ? "/products" : `/products/category/${encodeURIComponent(opts.category)}`;
  return request<ProductList>(`${base}?limit=${opts.limit}&skip=${opts.skip}`);
}

export async function getProductsByIds(ids: number[]): Promise<Map<number, Product | null>> {
  const entries = await Promise.all(
    ids.map(async (id) => {
      try {
        return [id, await getProduct(id)] as const;
      } catch (e) {
        if (e instanceof AppError && e.status === 404) return [id, null] as const;
        throw e;
      }
    }),
  );
  return new Map(entries);
}
