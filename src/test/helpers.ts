import request from "supertest";
import type { Express } from "express";
import { prisma } from "../lib/prisma.js";
import { seedUser } from "../../prisma/seed.js";

export const TEST_EMAIL = "user@example.com";
export const TEST_PASSWORD = "correct-horse";
export const TEST_NAMES = { firstName: "Test", lastName: "User" };

export async function loginAgent(app: Express, email = TEST_EMAIL, password = TEST_PASSWORD) {
  await seedUser(prisma, email, password, TEST_NAMES);
  const agent = request.agent(app);
  await agent.post("/api/auth/login").send({ email, password }).expect(200);
  return agent;
}
