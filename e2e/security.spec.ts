import { createHmac } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createBusiness, demo, PASSWORD, signUp, sql, toast } from "./helpers";

test("another business's pages, files and actions are out of reach", async ({ browser }) => {
  const a = await (await browser.newContext()).newPage(), z = await (await browser.newContext()).newPage();
  await signUp(a, "Owner A"); await signUp(z, "Owner Z");
  const sa = await demo(a), sz = await createBusiness(z, "Zed Ltd");
  const [ids] = await sql(`SELECT (SELECT id FROM "Invoice" i WHERE i."businessId" = b.id LIMIT 1) inv, (SELECT id FROM "Payment" p WHERE p."businessId" = b.id LIMIT 1) pay, (SELECT id FROM "Customer" c WHERE c."businessId" = b.id LIMIT 1) cust, (SELECT id FROM "Product" c WHERE c."businessId" = b.id LIMIT 1) prod, (SELECT id FROM "Employee" c WHERE c."businessId" = b.id LIMIT 1) emp FROM "Business" b WHERE slug = $1`, [sa]);
  const paths = (s: string) => [`sales/${ids.inv}`, `customers/${ids.cust}`, `inventory/${ids.prod}`, `team/${ids.emp}`].map((p) => `/b/${s}/${p}`);
  const files = (s: string) => [`pdf/invoice/${ids.inv}`, `pdf/receipt/${ids.pay}`].map((p) => `/b/${s}/${p}`);
  for (const p of [...paths(sa), ...files(sa)]) expect((await a.request.get(p)).status(), `owner ${p}`).toBe(200);
  // Through the other workspace's address, and with its record IDs inside their own workspace.
  for (const p of [`/b/${sa}`, `/b/${sa}/money`, ...paths(sa), ...paths(sz)]) { const r = await z.goto(p); const body = await z.locator("body").innerText(); expect(body, p).toMatch(/couldn.t find that|Page not found/); expect(body).not.toContain("Mama Esi"); expect(r!.status(), p).toBeLessThan(500); }
  for (const p of files(sa)) expect((await z.request.get(p)).status(), p).toBe(403);
  for (const p of files(sz)) expect((await z.request.get(p)).status(), p).toBe(404);
  expect((await z.request.get(`/b/${sa}/export/profit?format=xlsx`)).status()).toBe(403);
  expect((await z.request.post(`/b/${sa}/ai/chat`, { data: { message: "hi" } })).status()).toBe(403);
  // A real action, replayed with the other workspace's address.
  await z.goto(`/b/${sz}/customers`);
  await z.route("**/customers", async (r) => { if (r.request().method() !== "POST") return r.continue(); await r.continue({ postData: r.request().postData()!.replace(sz, sa) }); });
  await z.getByRole("button", { name: "Add customer" }).click();
  await z.getByLabel("Name", { exact: true }).fill("Intruder");
  await z.getByRole("button", { name: "Save" }).click();
  await toast(z, "You don't have access to this business");
  expect(await sql(`SELECT 1 FROM "Customer" WHERE name = 'Intruder'`)).toHaveLength(0);
});

test("signed-out visitors, webhooks and jobs", async ({ request, page }) => {
  await page.goto("/b/anything/money");
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/login?next=//evil.example");
  expect((await request.post("/b/x/ai/chat", { data: { message: "hi" } })).status()).toBe(401);
  expect((await request.get("/api/cron/daily")).status()).toBe(401);
  expect((await request.get("/api/cron/daily", { headers: { authorization: "Bearer e2e-cron" } })).status()).toBe(200);
  const body = JSON.stringify({ event: "charge.dispute.create", data: { id: Date.now() } });
  expect((await request.post("/api/webhooks/paystack", { data: body, headers: { "x-paystack-signature": "00" } })).status()).toBe(401);
  expect((await request.post("/api/webhooks/paystack", { data: Buffer.from(body), headers: { "content-type": "application/json", "x-paystack-signature": createHmac("sha512", "sk_test_e2e").update(body).digest("hex") } })).status()).toBe(200);
  expect((await request.post("/api/webhooks/stripe", { data: body })).status()).toBe(404);
  const h = (await request.get("/login")).headers();
  expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(h["x-content-type-options"]).toBe("nosniff");
});

test("sign-in returns only to this site, and password changes work", async ({ page }) => {
  const email = await signUp(page);
  await createBusiness(page);
  await page.goto("/account");
  await page.getByLabel("Current password").fill("wrong-password-1");
  await page.getByLabel("New password").fill("another-horse-10");
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByText("Your current password is wrong.")).toBeVisible();
  await page.getByLabel("Current password").fill(PASSWORD);
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByText("Password changed.")).toBeVisible();
  await page.context().clearCookies();
  await page.goto("/login?next=//evil.example");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("The email or password is wrong.")).toBeVisible();
  await page.getByLabel("Password").fill("another-horse-10");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/localhost:3100\/b\//);
});

test("an invited staff member sees only what staff may see", async ({ browser }) => {
  const o = await (await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] })).newPage();
  await signUp(o, "Owner");
  const slug = await createBusiness(o), email = `staff${Date.now()}@example.com`;
  await o.goto(`/b/${slug}/settings/team`);
  await o.getByRole("button", { name: "Invite" }).click();
  await o.getByLabel("Email").fill(email);
  await o.getByLabel("Role").selectOption("STAFF");
  await o.getByRole("button", { name: "Create invitation" }).click();
  await toast(o, "Invitation created");
  await o.getByRole("button", { name: "Copy link" }).click();
  const link = new URL(await o.evaluate(() => navigator.clipboard.readText()));

  const wrong = await (await browser.newContext()).newPage();
  await signUp(wrong, "Someone Else");
  await wrong.goto(link.pathname);
  await expect(wrong.getByRole("button", { name: /Join/ })).toHaveCount(0);

  const s = await (await browser.newContext()).newPage();
  await s.goto(link.pathname);
  await s.getByRole("link", { name: "Create an account" }).click();
  await s.getByLabel("Your name").fill("Staff Person");
  await s.getByLabel("Email").fill(email);
  await s.getByLabel("Password").fill(PASSWORD);
  await s.getByRole("button", { name: "Create account" }).click();
  await s.getByRole("button", { name: "Join Kofi Stores" }).click();
  await s.waitForURL(/\/b\//);
  const nav = s.locator("aside").first();
  await expect(nav.getByRole("link", { name: "Sales" })).toBeVisible();
  for (const n of ["Money", "Reports", "Employees", "Settings"]) await expect(nav.getByRole("link", { name: n })).toHaveCount(0);
  await expect(s.getByText("Net profit")).toHaveCount(0);
  for (const p of ["money", "money/transactions", "money/bills", "reports", "team", "team/payroll", "settings", "settings/billing", "settings/team", "settings/activity"]) { await s.goto(`/b/${slug}/${p}`); await expect(s.getByText(/couldn.t find that/), p).toBeVisible(); }
  expect((await s.request.get(`/b/${slug}/export/transactions?format=pdf`)).status()).toBe(403);
  // Removing access takes effect at once.
  await o.goto(`/b/${slug}/settings/team`);
  await o.getByRole("row", { name: /Staff Person/ }).getByRole("button", { name: "Remove" }).click();
  await o.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  await toast(o, "Team member removed");
  await s.goto(`/b/${slug}/sales`);
  await expect(s.getByText(/couldn.t find that|Page not found/)).toBeVisible();
});
