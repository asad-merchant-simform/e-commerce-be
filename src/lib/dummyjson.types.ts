export type Product = {
  id: number;
  title: string;
  description: string;
  category: string;
  price: number;
  thumbnail: string;
  [k: string]: unknown;
};

export type ProductList = {
  products: Product[];
  total: number;
  skip: number;
  limit: number;
};
