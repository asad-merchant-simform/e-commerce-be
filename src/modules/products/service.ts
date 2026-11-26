import { getProduct, listProducts, type Product, type ProductList } from "../../lib/dummyjson.js";
import type { ListQuery } from "./schema.js";

export type FrontPage = {
  beauty: ProductList;
  groceries: ProductList;
  smartphones: ProductList;
  watches: ProductList;
};

export async function getFrontPage(): Promise<FrontPage> {
  const one = (category: string) => listProducts({ category, limit: 1, skip: 0 });
  const [beauty, groceries, smartphones, watches] = await Promise.all([
    one("beauty"),
    one("groceries"),
    one("smartphones"),
    one("mens-watches"),
  ]);
  return { beauty, groceries, smartphones, watches };
}

export const listAll = (q: ListQuery): Promise<ProductList> => listProducts(q);
export const getById = (id: number): Promise<Product> => getProduct(id);
