import { defineConfig } from "vitest/config";
import dotenv from "dotenv";

dotenv.config({ path: ".env.test" });

export default defineConfig({
  test: {
    environment: "node",
    fileParallelism: false,
    env: {
      NODE_ENV: "test",
      DATABASE_URL: process.env.DATABASE_URL ?? "postgresql://placeholder:placeholder@localhost:5432/placeholder",
      JWT_SECRET: process.env.JWT_SECRET ?? "test-secret-test-secret-test-secret",
      CLIENT_ORIGIN: process.env.CLIENT_ORIGIN ?? "http://localhost:5173",
    },
  },
});
