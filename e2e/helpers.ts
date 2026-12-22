import { expect, type Page } from "@playwright/test";
import { Client } from "pg";
let n = 0;
export const PASSWORD = "correct-horse-9";
export async function signUp(page: Page, name = "Ama Test", next = "") {
  const email = `u${Date.now()}${process.pid}${n++}@example.com`;
  await page.goto(`/signup${next}`);
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/signup"));
  return email;
}
export async function createBusiness(page: Page, name = "Kofi Stores", country = "GH") {
  await page.goto("/onboarding");
  await page.getByLabel("Business name").fill(name);
  await page.getByLabel("Country", { exact: true }).selectOption(country);
  await page.getByRole("button", { name: "Create business" }).click();
  await page.waitForURL(/\/b\//);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Hello");
  return new URL(page.url()).pathname.split("/")[2]!;
}
export async function demo(page: Page) {
  await page.goto("/onboarding");
  await page.getByRole("button", { name: "Open a demo workspace" }).click();
  await page.waitForURL(/\/b\//, { timeout: 60_000 });
  return new URL(page.url()).pathname.split("/")[2]!;
}
export const toast = (page: Page, t: string | RegExp) => expect(page.locator("[data-sonner-toast]").filter({ hasText: t }).first()).toBeVisible({ timeout: 15_000 });
export async function sql(q: string, args: unknown[] = []) {
  const c = new Client({ connectionString: process.env.E2E_DATABASE_URL });
  await c.connect();
  try { return (await c.query(q, args)).rows; } finally { await c.end(); }
}
