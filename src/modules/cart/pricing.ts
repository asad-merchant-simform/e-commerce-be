export type Totals = {
  totalItems: number;
  subtotal: number;
  shippingCharge: number;
  tax: number;
  total: number;
};

const FREE_SHIPPING_CENTS = 500_00;
const SHIPPING_CENTS = 20_00;

const toCents = (n: number) => Math.round(n * 100);
const fromCents = (c: number) => c / 100;

export function computeTotals(lines: { price: number; quantity: number }[], taxRatePercent: number): Totals {
  const totalItems = lines.reduce((n, l) => n + l.quantity, 0);
  const subtotalCents = lines.reduce((s, l) => s + toCents(l.price) * l.quantity, 0);
  const shippingCents = lines.length === 0 || subtotalCents >= FREE_SHIPPING_CENTS ? 0 : SHIPPING_CENTS;
  const taxCents = Math.round((subtotalCents * taxRatePercent) / 100);
  return {
    totalItems,
    subtotal: fromCents(subtotalCents),
    shippingCharge: fromCents(shippingCents),
    tax: fromCents(taxCents),
    total: fromCents(subtotalCents + shippingCents + taxCents),
  };
}
