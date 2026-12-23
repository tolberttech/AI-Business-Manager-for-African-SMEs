import { expect, test } from "@playwright/test";
import ExcelJS from "exceljs";
import { createBusiness, signUp, sql, toast } from "./helpers";

const stat = (page: import("@playwright/test").Page, label: string) => page.locator("p", { hasText: new RegExp(`^${label}$`) }).locator("xpath=following-sibling::p[1]");

test("a shop's first week: accounts, stock, invoice, payment, expense, reports and files", async ({ page }) => {
  await signUp(page);
  const slug = await createBusiness(page), b = `/b/${slug}`;

  await page.goto(`${b}/money`);
  await page.getByRole("button", { name: "Add account" }).click();
  await page.getByLabel("Name", { exact: true }).fill("MTN MoMo");
  await page.getByLabel("Type").selectOption("MOBILE_MONEY");
  await page.getByLabel(/Balance today/).fill("1000");
  await page.getByRole("button", { name: "Save" }).click();
  await toast(page, "Account added");

  await page.goto(`${b}/customers`);
  await page.getByRole("button", { name: "Add customer" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Efua Bakery");
  await page.getByLabel(/Phone/).fill("+233 24 000 0000");
  await page.getByRole("button", { name: "Save" }).click();
  await toast(page, "Customer added");

  await page.goto(`${b}/inventory`);
  await page.getByRole("button", { name: "Add product" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Flour 10kg");
  await page.getByLabel(/Selling price/).fill("150");
  await page.getByLabel(/Cost each/).fill("100");
  await page.getByLabel(/In stock now/).fill("20");
  await page.getByLabel(/Warn me at/).fill("18");
  await page.getByRole("button", { name: "Save" }).click();
  await toast(page, "Product added");

  // Invoice: 3 × 150 − 50 discount + 15% tax = 460
  await page.goto(`${b}/sales/new?type=INVOICE`);
  await page.getByLabel("Customer", { exact: true }).selectOption({ label: "Efua Bakery" });
  await page.getByLabel("Product", { exact: true }).selectOption({ label: "Flour 10kg (20 left)" });
  await page.getByLabel("Quantity").fill("3");
  await page.getByLabel("Discount").fill("50");
  await page.getByLabel("VAT %").fill("15");
  await expect(page.locator("dl").getByText("GHS 460.00")).toBeVisible();
  await page.getByRole("button", { name: "Issue invoice" }).click();
  await page.waitForURL(/\/sales\/c/);
  await expect(page.getByRole("heading", { name: /INV-00001/ })).toBeVisible();
  const invoice = page.url().split("/").at(-1)!;

  // Paying more than is owed is refused; a part payment is accepted.
  await page.getByRole("button", { name: "Record payment" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(/Amount/).fill("500");
  await dialog.getByLabel("Paid into").selectOption({ label: "MTN MoMo (GHS)" });
  await dialog.getByLabel("Method").selectOption("MOBILE_MONEY");
  await dialog.getByRole("button", { name: "Record payment" }).click();
  await toast(page, /due|more than/i);
  await dialog.getByLabel(/Amount/).fill("200");
  await dialog.getByRole("button", { name: "Record payment" }).click();
  await toast(page, "Receipt REC-00001");
  await expect(page.getByText("Part paid")).toBeVisible();
  await expect(page.getByText("GHS 260.00").first()).toBeVisible();

  for (const link of [`pdf/invoice/${invoice}`, (await page.getByRole("link", { name: "REC-00001" }).getAttribute("href"))!.split(`${slug}/`)[1]]) {
    const r = await page.request.get(`${b}/${link}`);
    expect(r.headers()["content-type"]).toBe("application/pdf");
    expect((await r.body()).subarray(0, 5).toString()).toBe("%PDF-");
  }

  await page.goto(`${b}/money`);
  await page.getByRole("button", { name: "Expense" }).click();
  await page.getByLabel(/^Amount/).fill("30");
  await page.getByLabel("Paid from").selectOption({ label: "MTN MoMo (GHS)" });
  await page.getByLabel("Category").selectOption({ label: "Transport" });
  await page.getByLabel("Description").fill("Delivery");
  await page.getByLabel(/Receipt photo/).setInputFiles({ name: "fake.png", mimeType: "image/png", buffer: Buffer.from("<script>alert(1)</script>") });
  await page.getByRole("button", { name: "Save" }).click();
  await toast(page, "Please upload a PNG, JPEG or PDF"); // judged by content, not by name
  await page.getByLabel(/Receipt photo/).setInputFiles({ name: "big.png", mimeType: "image/png", buffer: Buffer.alloc(4 * 1024 * 1024 + 1) });
  await page.getByRole("button", { name: "Save" }).click();
  await toast(page, "smaller than 4 MB");
  await page.getByLabel(/Receipt photo/).setInputFiles({ name: "receipt.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64") });
  await page.getByRole("button", { name: "Save" }).click();
  await toast(page, "Expense recorded");

  // Revenue 400 (tax is not revenue) − goods 300 − transport 30 = 70. Cash 1000 + 200 − 30 = 1170.
  await page.goto(b);
  await expect(stat(page, "Revenue")).toHaveText("GHS 400.00");
  await expect(stat(page, "Expenses")).toHaveText("GHS 30.00");
  await expect(stat(page, "Net profit")).toHaveText("GHS 70.00");
  await expect(stat(page, "Cash balance")).toHaveText("GHS 1,170.00");
  await expect(stat(page, "Customers owe you")).toHaveText("GHS 260.00");
  await expect(stat(page, "Stock value")).toHaveText("GHS 1,700.00");
  await expect(stat(page, "Low stock")).toHaveText("1");

  const x = await page.request.get(`${b}/export/profit?format=xlsx`);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await x.body()) as unknown as ArrayBuffer);
  const cells: unknown[] = [];
  wb.getWorksheet("Result")!.eachRow((r) => cells.push([r.getCell(1).value, r.getCell(2).value]));
  expect(cells).toContainEqual(["Net profit", 70]);
  expect((await page.request.get(`${b}/export/profit?format=pdf`)).headers()["content-type"]).toBe("application/pdf");

  await page.keyboard.press("Control+k");
  await page.getByRole("searchbox", { name: "Search this business" }).fill("efua");
  await expect(page.getByRole("dialog").getByRole("link", { name: /Efua Bakery/ }).first()).toBeVisible();
  await page.keyboard.press("Escape");

  // Everything is in the activity log.
  await page.goto(`${b}/settings/activity`);
  for (const t of ["Invoice issue", "Payment", "Expense create"]) await expect(page.getByText(new RegExp(t, "i")).first()).toBeVisible();
});

test("purchase order, payroll and tasks", async ({ page }) => {
  await signUp(page);
  const slug = await createBusiness(page), b = `/b/${slug}`;
  await page.goto(`${b}/suppliers`);
  await page.getByRole("button", { name: "Add supplier" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Tema Mills");
  await page.getByRole("button", { name: "Save" }).click();
  await toast(page, "Supplier added");
  await page.goto(`${b}/inventory`);
  await page.getByRole("button", { name: "Add product" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Sugar");
  await page.getByLabel(/Selling price/).fill("20");
  await page.getByRole("button", { name: "Save" }).click();
  await toast(page, "Product added");

  await page.goto(`${b}/inventory/orders/new`);
  await page.getByLabel("Supplier").selectOption({ label: "Tema Mills" });
  await page.getByLabel("Product", { exact: true }).selectOption({ index: 1 });
  await page.getByLabel("Quantity").fill("10");
  await page.getByLabel("Cost each").fill("12.50");
  await page.getByRole("button", { name: "Create order" }).click();
  await page.waitForURL(/orders\/c/);
  await page.getByRole("button", { name: "Receive goods" }).click();
  await page.getByRole("dialog").getByLabel(/Sugar/).fill("4");
  await page.getByRole("button", { name: "Add to stock" }).click();
  await toast(page, "Bill BIL-00001 created");
  await expect(page.getByText("Part received")).toBeVisible();
  await page.goto(`${b}/money/bills`);
  await expect(page.getByRole("cell", { name: /GHS 50.00/ }).first()).toBeVisible();

  await page.goto(`${b}/team`);
  await page.getByRole("button", { name: "Add employee" }).click();
  await page.getByLabel("Full name").fill("Yaw Boateng");
  await page.getByLabel(/Monthly salary/).fill("800");
  await page.getByLabel(/Department/).fill("Sales");
  await page.getByRole("button", { name: "Save" }).click();
  await toast(page, "Employee added");
  await page.goto(`${b}/team/attendance`);
  await page.getByRole("radio", { name: "Late" }).click();
  await page.getByRole("button", { name: "Save attendance" }).click();
  await toast(page, "Attendance saved");
  await page.goto(`${b}/team/payroll`);
  await page.getByRole("button", { name: "Prepare payroll" }).click();
  await page.getByRole("button", { name: "Prepare", exact: true }).click();
  await page.waitForURL(/payroll\/c/);
  await page.getByRole("button", { name: "Adjust" }).click();
  await page.getByLabel(/Allowances/).fill("50");
  await page.getByLabel(/Deductions/).fill("100");
  await page.getByRole("button", { name: "Save" }).click();
  await toast(page, "Payslip saved");
  await expect(page.getByRole("cell", { name: "GHS 750.00" })).toBeVisible();
  // Cash can't go below zero, so an unfunded payroll is refused.
  await page.getByRole("button", { name: "Record as paid" }).click();
  await page.getByRole("button", { name: "Record payment" }).click();
  await toast(page, /not enough|only has|below/i);

  await page.goto(`${b}/tasks`);
  await page.getByRole("button", { name: "Add task" }).click();
  await page.getByLabel("Task", { exact: true }).fill("Count stock");
  await page.getByRole("button", { name: "Save" }).click();
  await toast(page, "Task added");
  await page.getByRole("button", { name: "Mark done" }).click();
  await expect(page.getByRole("region", { name: /Done 1/ })).toContainText("Count stock");
});

test("subscription limits, admin payments and country prices", async ({ page, browser }) => {
  const email = await signUp(page);
  const slug = await createBusiness(page, "Trial Shop"), b = `/b/${slug}`;
  await sql(`UPDATE "Subscription" SET "trialEndsAt" = now() - interval '1 day' WHERE "businessId" = (SELECT id FROM "Business" WHERE slug = $1)`, [slug]);
  for (const p of ["inventory", "money/budgets", "team", "inventory/orders", "reports?report=comparison"]) {
    await page.goto(`${b}/${p}`);
    await expect(page.getByText(/Included from the/)).toBeVisible();
  }
  expect((await page.request.get(`${b}/export/profit?format=pdf`)).status()).toBe(402);

  const admin = await (await browser.newContext()).newPage();
  const adminEmail = await signUp(admin, "Platform Admin");
  expect((await admin.goto("/admin"))!.status()).toBe(404);
  await sql(`UPDATE "user" SET "isPlatformAdmin" = true WHERE email = $1`, [adminEmail]);
  await admin.goto(`/admin/businesses?q=${encodeURIComponent(email)}`);
  await admin.getByRole("link", { name: "Trial Shop" }).click();
  await admin.getByRole("button", { name: "Record payment" }).click();
  await admin.getByLabel("Amount received").fill("300");
  await admin.getByLabel("Currency").selectOption("GHS");
  await admin.getByLabel(/How it was paid/).fill("MoMo ref 123");
  await admin.getByRole("dialog").getByRole("button", { name: "Record payment" }).click();
  await toast(admin, "Payment recorded and plan updated");
  await admin.goto("/admin/pricing");
  await admin.getByRole("button", { name: "Set price" }).click();
  await admin.getByLabel("Country").selectOption("GH");
  await admin.getByLabel("Plan").selectOption("BUSINESS");
  await admin.getByLabel("Currency").selectOption("GHS");
  await admin.getByLabel("Price a month").fill("590");
  await admin.getByRole("button", { name: "Save" }).click();
  await toast(admin, "Price saved");

  await admin.goto("/admin/health");
  await expect(admin.getByText("Paystack: ready")).toBeVisible();
  await admin.goto("/admin");
  await expect(admin.getByText("Paying businesses")).toBeVisible();

  await page.goto(`${b}/settings/billing`);
  await expect(page.getByText("GHS 590")).toBeVisible();
  await expect(page.getByRole("cell", { name: "GHS 300.00" })).toBeVisible();
  await page.getByRole("button", { name: /^Switch on/ }).click();
  await page.getByRole("button", { name: "Switch plan" }).click();
  await toast(page, "Your plan change is saved");
  await page.getByRole("button", { name: "Keep Professional instead" }).click();
  await toast(page, "Your plan change is saved");
  await page.getByRole("button", { name: "Upgrade" }).click();
  await expect(page.getByRole("button", { name: /Paystack/ })).toBeVisible();
  await page.goto(`${b}/inventory`);
  await expect(page.getByRole("button", { name: "Add product" })).toBeVisible();
  await page.goto("/?country=GH");
  await expect(page.locator("#pricing").getByText("GHS 590")).toBeVisible();
});
