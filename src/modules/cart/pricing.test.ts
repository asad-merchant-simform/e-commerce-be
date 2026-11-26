import { describe, it, expect } from "vitest";
import { computeTotals } from "./pricing.js";

describe("computeTotals", () => {
  it("empty cart -> all zeros incl. shipping", () => {
    expect(computeTotals([], 8)).toEqual({ totalItems: 0, subtotal: 0, shippingCharge: 0, tax: 0, total: 0 });
  });
  it("subtotal 499.99 -> shipping 20", () => {
    expect(computeTotals([{ price: 499.99, quantity: 1 }], 0).shippingCharge).toBe(20);
  });
  it("subtotal exactly 500 -> free shipping", () => {
    expect(computeTotals([{ price: 250, quantity: 2 }], 0).shippingCharge).toBe(0);
  });
  it("subtotal 500.01 -> free shipping", () => {
    expect(computeTotals([{ price: 500.01, quantity: 1 }], 0).shippingCharge).toBe(0);
  });
  it("tax 8% of 100 -> 8", () => {
    const t = computeTotals([{ price: 100, quantity: 1 }], 8);
    expect(t.tax).toBe(8);
    expect(t.total).toBe(128);
  });
  it("tax rate 0 -> 0", () => {
    expect(computeTotals([{ price: 100, quantity: 1 }], 0).tax).toBe(0);
  });
  it("0.1 + 0.2 has no float artefacts", () => {
    const t = computeTotals([{ price: 0.1, quantity: 1 }, { price: 0.2, quantity: 1 }], 0);
    expect(t.subtotal).toBe(0.3);
    expect(t.total).toBe(20.3);
  });
  it("tax rounds half up to 2 decimals (19.99 @ 7.5% = 1.50)", () => {
    expect(computeTotals([{ price: 19.99, quantity: 1 }], 7.5).tax).toBe(1.5);
  });
  it("totalItems sums quantities", () => {
    expect(computeTotals([{ price: 1, quantity: 2 }, { price: 1, quantity: 3 }], 0).totalItems).toBe(5);
  });
  it("total = subtotal + shipping + tax", () => {
    const t = computeTotals([{ price: 100, quantity: 3 }], 10);
    expect(t).toEqual({ totalItems: 3, subtotal: 300, shippingCharge: 20, tax: 30, total: 350 });
  });
});
