import { describe, it, expect, vi, afterEach } from "vitest";
import { pickRandomStatus } from "./status.js";

afterEach(() => vi.restoreAllMocks());

describe("pickRandomStatus", () => {
  it("only returns valid statuses and eventually all five", () => {
    let seed = 42;
    vi.spyOn(Math, "random").mockImplementation(() => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    });
    const valid = ["PENDING", "IN_PROGRESS", "SHIPPED", "DELIVERED", "CANCELLED"];
    const seen = new Set<string>();
    for (let i = 0; i < 2000; i++) seen.add(pickRandomStatus());
    expect([...seen].every((s) => valid.includes(s))).toBe(true);
    expect(seen.size).toBe(5);
  });

  it("edge values of Math.random map to a valid status", () => {
    for (const r of [0, 0.999999999]) {
      vi.spyOn(Math, "random").mockReturnValue(r);
      expect(["PENDING", "IN_PROGRESS", "SHIPPED", "DELIVERED", "CANCELLED"]).toContain(pickRandomStatus());
      vi.restoreAllMocks();
    }
  });
});
