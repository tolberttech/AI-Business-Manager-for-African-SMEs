import "server-only";
import { addDays, addMonths, monthStart } from "@/lib/dates";
import { systemDb } from "../db";
import { withTenant, type Ctx } from "../context";
import * as crm from "./crm";
import * as fin from "./finance";
import * as inv from "./inventory";
import { refreshNotifications } from "./jobs";
import * as people from "./people";
import * as sales from "./sales";
import { createBusiness } from "./workspace";

/**
 * Builds a clearly labelled sample business through the same services real users go
 * through, so its ledger, stock and reports are internally consistent.
 */
export async function createDemoWorkspace(user: { id: string; name: string }) {
  const b = await createBusiness(user, { name: "Demo: Mama Esi Provisions", industry: "Retail shop", country: "GH", currency: "GHS" }, true);
  try {
    await withTenant({ businessId: b.id, userId: user.id, name: user.name, role: "OWNER", source: "SYSTEM" }, seed, 120_000);
  } catch (e) {
    await systemDb.business.delete({ where: { id: b.id } }).catch(() => {});
    throw e;
  }
  return b.slug;
}

async function seed(ctx: Ctx) {
  const T = ctx.today;
  await ctx.db.business.update({ where: { id: ctx.businessId }, data: { address: "Sample Street, Accra", phone: "+233 00 000 0000", taxRate: 0, invoiceNotes: "Sample document from a demo workspace." } });
  const cash = await ctx.db.financialAccount.findFirstOrThrow();
  const start = addMonths(monthStart(T), -3);
  await fin.setRate(ctx, { currency: "USD", rate: 12.4, date: start });
  const bank = await fin.createAccount(ctx, { name: "Business bank account", type: "BANK", purpose: "OPERATIONAL", currency: "GHS", openingBalance: 0 });
  const momo = await fin.createAccount(ctx, { name: "Mobile money", type: "MOBILE_MONEY", purpose: "OPERATIONAL", currency: "GHS", openingBalance: 0 });
  await fin.createAccount(ctx, { name: "Emergency savings", type: "BANK", purpose: "EMERGENCY", currency: "USD", openingBalance: 400 });
  const post = (accountId: string, amount: number) => fin.postTransaction(ctx, { accountId, kind: "OPENING_BALANCE", amount, date: start, description: "Opening balance" });
  await post(cash.id, 4000); await post(bank.id, 22000); await post(momo.id, 3000);
  const cats = new Map((await ctx.db.category.findMany()).map((c) => [c.name, c.id]));

  const sup = await crm.createSupplier(ctx, { name: "Tema Wholesale (sample)", phone: "+233 00 000 0001" });
  const goods: [string, number, number, number, number, number][] = [["Rice 5kg", 95, 72, 160, 20, 5], ["Cooking oil 1L", 38, 28, 170, 25, 6], ["Sugar 1kg", 18, 13, 220, 30, 7], ["Tomato paste", 9, 6, 260, 40, 7], ["Powdered milk", 52, 41, 85, 60, 2], ["Bath soap", 12, 8, 150, 20, 1], ["Umbrella", 65, 45, 25, 0, 0]];
  const products = [];
  for (const [name, salePrice, costPrice, openingQuantity, reorderLevel, pace] of goods) products.push({ pace, ...(await inv.createProduct(ctx, { name, category: "Provisions", unit: "unit", isService: false, salePrice, costPrice, openingQuantity, reorderLevel, supplierId: sup.id })) });
  await ctx.db.product.updateMany({ data: { createdAt: start } });

  const customers = [];
  for (const name of ["Akosua Catering (sample)", "Bright Future School (sample)", "Kwame Boateng (sample)", "Hilltop Guesthouse (sample)"]) customers.push(await crm.createCustomer(ctx, { name, phone: "+233 00 000 0002" }));

  // Deterministic, so every demo looks the same.
  const totalDays = Math.round((T.getTime() - start.getTime()) / 86_400_000);
  for (let n = 1; n <= totalDays; n += 3) {
    const items = products.filter((p, i) => p.pace > 0 && (n / 3 + i) % 3 < 2).map((p, i) => ({ productId: p.id, description: p.name, unitPrice: Number(p.salePrice), quantity: Math.max(1, Math.round(p.pace * (0.6 + ((n * 7 + i * 5) % 10) / 12) * (0.7 + (n / totalDays) * 0.35))) }));
    const stock = new Map((await ctx.db.product.findMany({ select: { id: true, quantity: true } })).map((p) => [p.id, Number(p.quantity)]));
    const ok = items.filter((i) => (stock.get(i.productId) ?? 0) >= i.quantity);
    if (!ok.length) continue;
    const date = addDays(start, n);
    if (n % 5 === 0) {
      const c = customers[(n / 5) % customers.length | 0]!;
      const x = await sales.createInvoice(ctx, { type: "INVOICE", customerId: c.id, issueDate: date, dueDate: addDays(date, 14), items: ok.map((i) => ({ ...i, quantity: Math.min(stock.get(i.productId)!, i.quantity * 2) })), discount: 0, taxRate: 0, draft: false });
      if (n < totalDays - 25) await sales.recordPayment(ctx, { invoiceId: x.id, amount: Number(x.total), date: addDays(date, 9), accountId: bank.id, method: "BANK_TRANSFER" });
    } else await sales.createInvoice(ctx, { type: "SALE", issueDate: date, items: ok, discount: 0, taxRate: 0, draft: false, payment: n % 2 ? { accountId: cash.id, method: "CASH" } : { accountId: momo.id, method: "MOBILE_MONEY" } });
  }
  const spend = async (cat: string, amount: number, date: Date, description: string, accountId = bank.id) => { if (date <= T) await fin.recordTransaction(ctx, { kind: "EXPENSE", accountId, amount, date, categoryId: cats.get(cat)!, description }); };
  for (let m = 0; m < 4; m++) {
    const d = addMonths(start, m);
    await spend("Rent", 900, addDays(d, 0), "Shop rent");
    await spend("Utilities", 180 + m * 45, addDays(d, 4), "Electricity and water");
    await spend("Transport", 140 + m * 20, addDays(d, 9), "Delivery and pickup", cash.id);
    await spend("Airtime and internet", 80, addDays(d, 11), "Data bundle", momo.id);
  }
  const month = monthStart(T);
  for (const [c, amount] of [["Utilities", 300], ["Transport", 250], ["Rent", 900]] as const) await fin.setBudget(ctx, { categoryId: cats.get(c)!, month, amount });
  await fin.createLoan(ctx, { direction: "BORROWED", counterparty: "Sample Savings & Loans", principal: 5000, accountId: bank.id, interestRate: 24, startDate: addMonths(start, 1), dueDate: addMonths(T, 4) });

  const e1 = await people.createEmployee(ctx, { name: "Yaw (sample)", jobTitle: "Shop attendant", department: "Sales", startDate: start, salary: 850 });
  const e2 = await people.createEmployee(ctx, { name: "Efua (sample)", jobTitle: "Stock keeper", department: "Stores", startDate: start, salary: 900 });
  for (let i = 1; i <= 20; i++) await people.markAttendance(ctx, { date: addDays(T, -i), entries: [{ employeeId: e1.id, status: i % 7 === 0 ? "LATE" : "PRESENT" }, { employeeId: e2.id, status: i === 6 ? "ABSENT" : "PRESENT" }] });
  const pr = await people.createPayroll(ctx, { month: addMonths(month, -1) });
  await people.payPayroll(ctx, { id: pr.id, accountId: bank.id, date: month });
  await people.createTask(ctx, { title: "Count stock on the top shelf", employeeId: e2.id, dueDate: addDays(T, 2) });
  await people.createTask(ctx, { title: "Call Tema Wholesale about rice prices", employeeId: e1.id, dueDate: addDays(T, 4) });
  const rice = products[0]!;
  await inv.createPurchaseOrder(ctx, { supplierId: sup.id, orderDate: addDays(T, -2), expectedDate: addDays(T, 3), items: [{ productId: rice.id, quantity: 100, unitCost: 73 }] });
  await crm.createFollowUp(ctx, { customerId: customers[1]!.id, dueDate: addDays(T, 1), note: "Ask about next term's order" });
  await refreshNotifications(ctx);
}
