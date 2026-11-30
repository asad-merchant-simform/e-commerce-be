import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../../app.js";
import { COUNTRY_CODES, isCountryCode } from "./data.js";

describe("countries", () => {
  it("GET /api/countries is public, sorted by name, includes India", async () => {
    const res = await request(createApp()).get("/api/countries");
    expect(res.status).toBe(200);
    expect(res.body).toContainEqual({ code: "IN", name: "India" });
    expect(res.body).toContainEqual({ code: "US", name: "United States" });
    const names: string[] = res.body.map((c: { name: string }) => c.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "en")));
    expect(res.body).toHaveLength(COUNTRY_CODES.length);
  });

  it("every code is unique, 2 uppercase letters and resolves to a real name", async () => {
    expect(new Set(COUNTRY_CODES).size).toBe(COUNTRY_CODES.length);
    const names = new Intl.DisplayNames("en", { type: "region" });
    for (const code of COUNTRY_CODES) {
      expect(code).toMatch(/^[A-Z]{2}$/);
      expect(names.of(code)).not.toBe(code);
    }
  });

  it("isCountryCode is strict (case-sensitive, known codes only)", () => {
    expect(isCountryCode("IN")).toBe(true);
    expect(isCountryCode("in")).toBe(false);
    expect(isCountryCode("XX")).toBe(false);
  });
});
