import { prisma } from "../../lib/prisma.js";
import { listProducts } from "../../lib/dummyjson.js";
import { randInt, chance } from "./util.js";

export type SimProduct = { id: number; title: string; price: number; thumbnail: string };

/** Initial stock: most products are well stocked, a few start low or out so the demo has alerts. */
export function initialStock(): number {
  const r = Math.random();
  if (r < 0.08) return 0;
  if (r < 0.2) return randInt(1, 10);
  return randInt(30, 160);
}

/** Fills CatalogProduct from DummyJSON the first time; later runs reuse the table. */
export async function ensureCatalog(): Promise<void> {
  if ((await prisma.catalogProduct.count()) > 0) return;
  const { products } = await listProducts({ limit: 0, skip: 0 }); // limit=0 returns everything
  await prisma.catalogProduct.createMany({
    data: products.map((p) => ({
      id: p.id,
      title: p.title,
      category: p.category,
      price: p.price,
      thumbnail: p.thumbnail ?? "",
      stock: initialStock(),
      published: !chance(0.04),
    })),
    skipDuplicates: true,
  });
}

/** Products shoppers can actually buy right now. */
export async function loadBuyable(): Promise<SimProduct[]> {
  const rows = await prisma.catalogProduct.findMany({ where: { published: true, stock: { gt: 0 } } });
  return rows.map((r) => ({ id: r.id, title: r.title, price: r.price.toNumber(), thumbnail: r.thumbnail }));
}

/** Out-of-stock published products occasionally get restocked, so the demo never runs dry. */
export async function restockSome(): Promise<void> {
  await prisma.$executeRaw`UPDATE "CatalogProduct" SET stock = 30 + floor(random() * 50)::int WHERE stock = 0 AND published AND random() < 0.05`;
}
