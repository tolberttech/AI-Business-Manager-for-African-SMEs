import { expect, test } from "@playwright/test";
import { demo, signUp, sql } from "./helpers";
const taxis = async (slug: string) => (await sql(`SELECT t.id FROM "Transaction" t JOIN "Business" b ON b.id = t."businessId" WHERE b.slug = $1 AND t.description = 'Taxi to the market'`, [slug])).length;

test("the assistant answers from records and changes nothing without confirmation", async ({ page }) => {
  await signUp(page);
  const slug = await demo(page), box = () => page.getByLabel("Message the assistant");
  await page.getByRole("button", { name: "Ask AI" }).click();
  const panel = page.getByRole("complementary", { name: "Assistant" });
  await box().fill("Who owes me money?"); await box().press("Enter");
  await expect(panel.getByText("From your records: Customer debts")).toBeVisible();
  await expect(panel.getByText(/Not found directly/)).toHaveCount(0);
  await box().fill("Just guess my revenue"); await box().press("Enter");
  await expect(panel.getByText(/Not found directly in your records.*987,654/)).toBeVisible();

  await box().fill("I paid 25 for a taxi"); await box().press("Enter");
  await expect(panel.getByText("Needs your confirmation")).toBeVisible();
  expect(await taxis(slug)).toBe(0);
  await panel.getByRole("button", { name: "Cancel" }).click();
  await expect(panel.getByText("Cancelled. Nothing was changed.")).toBeVisible();
  expect(await taxis(slug)).toBe(0);
  await box().fill("Record the taxi after all"); await box().press("Enter");
  await panel.getByRole("button", { name: "Confirm" }).click();
  await expect(panel.getByText("Done", { exact: true })).toBeVisible();
  expect(await taxis(slug)).toBe(1);

  await page.goto(`/b/${slug}/assistant`);
  await page.getByRole("link", { name: /Who owes me money/ }).click();
  await expect(page.getByText("Not found directly", { exact: false }).first()).toBeVisible();
  page.on("dialog", (d) => d.accept());
  await page.getByRole("button", { name: /Delete conversation/ }).click();
  await expect(page.getByRole("link", { name: /Who owes me money/ })).toHaveCount(0);
  await page.goto(`/b/${slug}`);
  await page.getByRole("button", { name: "Get recommendations" }).click();
  await expect(page.getByText("Focus on collecting what customers owe you.")).toBeVisible();
  await page.goto(`/b/${slug}/settings/activity`);
  await expect(page.getByText("With the assistant").first()).toBeVisible();
});
