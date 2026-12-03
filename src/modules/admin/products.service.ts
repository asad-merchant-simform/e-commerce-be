import { prisma } from "../../lib/prisma.js";
import { AppError } from "../../lib/errors.js";
import { LOW_STOCK_MAX } from "./overview.service.js";

export type AdminProduct = {
  id: number;
  name: string;
  category: string;
  price: number;
  stock: number;
  sold30d: number;
  published: boolean;
  thumbnail: string;
};

export type AdminProductsData = {
  items: AdminProduct[];
  categories: string[];
  summary: { products: number; inventoryValue: number; low: number; out: number };
  bestSellers: { name: string; units: number }[];
  lowStockMax: number;
};

type Row = { id: number; title: string; category: string; price: { toNumber(): number }; stock: number; published: boolean; thumbnail: string };

const toProduct = (r: Row, sold30d: number): AdminProduct => ({
  id: r.id,
  name: r.title,
  category: r.category,
  price: r.price.toNumber(),
  stock: r.stock,
  sold30d,
  published: r.published,
  thumbnail: r.thumbnail,
});

export async function getProducts(now = Date.now()): Promise<AdminProductsData> {
  const since = new Date(now - 30 * 86_400_000);
  const [rows, sold] = await Promise.all([
    prisma.catalogProduct.findMany({ orderBy: { id: "asc" } }),
    prisma.orderItem.groupBy({
      by: ["productId"],
      where: { order: { createdAt: { gte: since }, status: { not: "CANCELLED" } } },
      _sum: { quantity: true },
    }),
  ]);
  const soldBy = new Map(sold.map((s) => [s.productId, s._sum.quantity ?? 0]));
  const items = rows.map((r) => toProduct(r, soldBy.get(r.id) ?? 0));
  return {
    items,
    categories: [...new Set(items.map((p) => p.category))].sort(),
    summary: {
      products: items.length,
      inventoryValue: Math.round(items.reduce((n, p) => n + p.price * p.stock, 0) * 100) / 100,
      low: items.filter((p) => p.stock > 0 && p.stock <= LOW_STOCK_MAX).length,
      out: items.filter((p) => p.stock === 0).length,
    },
    bestSellers: [...items]
      .filter((p) => p.sold30d > 0)
      .sort((a, b) => b.sold30d - a.sold30d)
      .slice(0, 5)
      .map((p) => ({ name: p.name, units: p.sold30d })),
    lowStockMax: LOW_STOCK_MAX,
  };
}

export async function setPublished(id: number, published: boolean): Promise<{ id: number; published: boolean }> {
  try {
    const r = await prisma.catalogProduct.update({ where: { id }, data: { published } });
    return { id: r.id, published: r.published };
  } catch (e) {
    if ((e as { code?: string }).code === "P2025") throw new AppError(404, "PRODUCT_NOT_FOUND", "Product not found");
    throw e;
  }
}
