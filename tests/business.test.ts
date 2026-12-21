import { describe, expect, it } from "vitest";
import * as crm from "@/server/services/crm";
import * as fin from "@/server/services/finance";
import * as inv from "@/server/services/inventory";
import * as people from "@/server/services/people";
import * as rep from "@/server/services/reports";
import * as sales from "@/server/services/sales";
import { refreshNotifications } from "@/server/services/jobs";
import { invoicePdf, receiptPdf } from "@/server/services/pdf";
import { day, makeBusiness } from "./helpers";
import type { Ctx } from "@/server/context";

const balance = async (c: Ctx, id: string) => (await fin.accountBalance(c, id)).toNumber();
const range = { from: day(-40), to: day() };
const pay = (accountId: string) => ({ accountId, method: "CASH" as const });
const product = { name: "Rice 5kg", unit: "bag", isService: false, salePrice: 100, costPrice: 60, openingQuantity: 10, reorderLevel: 3 };

describe("finance", () => {
  it("tracks balances, categories and cash flow", async () => {
    const { as, cash, cat } = await makeBusiness();
    const income = await cat("Other income"), rent = await cat("Rent");
    await as((c) => fin.recordTransaction(c, { kind: "INCOME", accountId: cash.id, amount: 1000.5, date: day(-2), categoryId: income.id, description: "Grant" }));
    await as((c) => fin.recordTransaction(c, { kind: "EXPENSE", accountId: cash.id, amount: 300.25, date: day(-1), categoryId: rent.id, description: "Rent" }));
    await as(async (c) => {
      expect(await balance(c, cash.id)).toBe(700.25);
      const pl = await rep.profitAndLoss(c, range);
      expect(pl.totalRevenue.toNumber()).toBe(1000.5);
      expect(pl.netProfit.toNumber()).toBe(700.25);
      const cf = await rep.cashFlow(c, { from: day(-1), to: day() });
      expect([cf.opening, cf.net, cf.closing].map(Number)).toEqual([1000.5, -300.25, 700.25]);
    });
  });
  it("refuses overdrawn cash, future dates and mismatched categories", async () => {
    const { as, cash, cat } = await makeBusiness();
    const rent = await cat("Rent");
    const base = { kind: "EXPENSE" as const, accountId: cash.id, amount: 5, date: day(), categoryId: rent.id, description: "x" };
    await expect(as((c) => fin.recordTransaction(c, base))).rejects.toThrow(/only has/);
    await expect(as((c) => fin.recordTransaction(c, { ...base, kind: "INCOME" }))).rejects.toThrow(/income category/);
    await expect(as((c) => fin.recordTransaction(c, { ...base, date: day(3) }))).rejects.toThrow(/future/);
  });
  it("converts currencies and keeps the conversion history", async () => {
    const { as, cash, cat } = await makeBusiness();
    await expect(as((c) => fin.createAccount(c, { name: "USD", type: "BANK", purpose: "SAVINGS", currency: "USD", openingBalance: 0 }))).rejects.toThrow(/exchange rate/);
    await as((c) => fin.setRate(c, { currency: "USD", rate: 12, date: day(-10) }));
    const usd = await as((c) => fin.createAccount(c, { name: "USD", type: "BANK", purpose: "SAVINGS", currency: "USD", openingBalance: 100 }));
    const income = await cat("Other income");
    await as((c) => fin.recordTransaction(c, { kind: "INCOME", accountId: cash.id, amount: 1300, date: day(), categoryId: income.id, description: "x" }));
    await as((c) => fin.createTransfer(c, { fromAccountId: cash.id, toAccountId: usd.id, fromAmount: 1300, toAmount: 100, date: day() }));
    await as(async (c) => {
      const accs = await fin.listAccounts(c);
      expect(accs.find((a) => a.id === usd.id)!.balance.toNumber()).toBe(200);
      expect(accs.find((a) => a.id === usd.id)!.baseBalance!.toNumber()).toBe(2400);
      expect((await c.db.transfer.findFirstOrThrow()).rate.toNumber()).toBeCloseTo(100 / 1300, 7);
      expect((await rep.profitAndLoss(c, range)).totalRevenue.toNumber()).toBe(1300); // transfers are not income
    });
  });
  it("keeps loan principal out of profit and interest in it", async () => {
    const { as, cash } = await makeBusiness();
    const loan = await as((c) => fin.createLoan(c, { direction: "BORROWED", counterparty: "Bank", principal: 1000, accountId: cash.id, interestRate: 10, startDate: day(-5) }));
    await as((c) => fin.recordLoanPayment(c, { loanId: loan.id, accountId: cash.id, principal: 400, interest: 50, date: day() }));
    await expect(as((c) => fin.recordLoanPayment(c, { loanId: loan.id, accountId: cash.id, principal: 601, interest: 0, date: day() }))).rejects.toThrow(/outstanding/);
    await as(async (c) => {
      expect(await balance(c, cash.id)).toBe(550);
      expect((await rep.profitAndLoss(c, range)).netProfit.toNumber()).toBe(-50);
      expect((await rep.loansSummary(c)).weOwe.toNumber()).toBe(600);
    });
  });
  it("counts bills as expenses when received, once, and tracks budgets", async () => {
    const { as, cash, cat } = await makeBusiness();
    const cata = await cat("Marketing"), income = await cat("Sales");
    await as((c) => fin.recordTransaction(c, { kind: "INCOME", accountId: cash.id, amount: 500, date: day(), categoryId: income.id, description: "x" }));
    const bill = await as((c) => fin.createBill(c, { categoryId: cata.id, description: "Radio ad", billDate: day(), total: 200 }));
    await as((c) => fin.payBill(c, { billId: bill.id, accountId: cash.id, amount: 150, date: day() }));
    await expect(as((c) => fin.payBill(c, { billId: bill.id, accountId: cash.id, amount: 51, date: day() }))).rejects.toThrow(/due/);
    await as(async (c) => {
      const pl = await rep.profitAndLoss(c, range);
      expect(pl.totalExpenses.toNumber()).toBe(200);
      expect((await rep.payables(c)).total.toNumber()).toBe(50);
      const month = new Date(Date.UTC(c.today.getUTCFullYear(), c.today.getUTCMonth(), 1));
      await fin.setBudget(c, { categoryId: cata.id, month, amount: 400 });
      expect((await fin.budgetStatus(c))[0]!.usedPct).toBe(50);
    });
  });
});

describe("sales and stock", () => {
  it("runs invoice → stock → payments → receipt → void", async () => {
    const { as, cash } = await makeBusiness();
    const cust = await as((c) => crm.createCustomer(c, { name: "Kofi" }));
    const p = await as((c) => inv.createProduct(c, product));
    const i = await as((c) => sales.createInvoice(c, { type: "INVOICE", customerId: cust.id, issueDate: day(-1), dueDate: day(6), items: [{ productId: p.id, description: p.name, quantity: 4, unitPrice: 100 }], discount: 20, taxRate: 15, draft: false }));
    expect([i.number, i.status, i.total.toString()]).toEqual(["INV-00001", "SENT", "437"]);
    await as(async (c) => {
      expect((await c.db.product.findFirstOrThrow()).quantity.toNumber()).toBe(6);
      const pl = await rep.profitAndLoss(c, range);
      expect([pl.invoicedSales, pl.cogs, pl.grossProfit, pl.taxCollected].map(Number)).toEqual([380, 240, 140, 57]);
    });
    const pm = await as((c) => sales.recordPayment(c, { invoiceId: i.id, amount: 200, date: day(), ...pay(cash.id) }));
    expect(pm.receiptNumber).toBe("REC-00001");
    await expect(as((c) => sales.recordPayment(c, { invoiceId: i.id, amount: 237.01, date: day(), ...pay(cash.id) }))).rejects.toThrow(/due/);
    await expect(as((c) => sales.voidInvoice(c, i.id))).rejects.toThrow(/Reverse the payments/);
    await as(async (c) => {
      expect((await sales.getInvoice(c, i.id)).status).toBe("PARTIAL");
      expect((await rep.receivables(c)).total.toNumber()).toBe(237);
      const full = await sales.getInvoice(c, i.id);
      expect((await invoicePdf(c, full)).subarray(0, 5).toString()).toBe("%PDF-");
      expect((await receiptPdf(c, full, pm.id)).length).toBeGreaterThan(1000);
    });
    await as((c) => sales.reversePayment(c, pm.id));
    await as((c) => sales.voidInvoice(c, i.id));
    await as(async (c) => {
      const prod = await c.db.product.findFirstOrThrow();
      expect([prod.quantity, prod.costPrice].map(Number)).toEqual([10, 60]);
      expect(await balance(c, cash.id)).toBe(0);
      expect((await rep.profitAndLoss(c, range)).netProfit.toNumber()).toBe(0);
    });
  });
  it("never oversells or overpays under concurrency", async () => {
    const { as, cash } = await makeBusiness();
    const p = await as((c) => inv.createProduct(c, { ...product, openingQuantity: 5 }));
    const sell = () => as((c) => sales.createInvoice(c, { type: "SALE", issueDate: day(), items: [{ productId: p.id, description: "x", quantity: 3, unitPrice: 100 }], discount: 0, taxRate: 0, draft: false, payment: pay(cash.id) }));
    const r = await Promise.allSettled([sell(), sell(), sell()]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    await as(async (c) => { expect((await c.db.product.findFirstOrThrow()).quantity.toNumber()).toBe(2); expect(await balance(c, cash.id)).toBe(300); expect(await c.db.invoice.count()).toBe(1); });
    const cust = await as((c) => crm.createCustomer(c, { name: "A" }));
    const i = await as((c) => sales.createInvoice(c, { type: "INVOICE", customerId: cust.id, issueDate: day(), items: [{ description: "Work", quantity: 1, unitPrice: 100 }], discount: 0, taxRate: 0, draft: false }));
    const pays = await Promise.allSettled([1, 2, 3].map(() => as((c) => sales.recordPayment(c, { invoiceId: i.id, amount: 60, date: day(), ...pay(cash.id) }))));
    expect(pays.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  });
  it("converts quotations once and enforces credit limits", async () => {
    const { as } = await makeBusiness();
    const cust = await as((c) => crm.createCustomer(c, { name: "Esi", creditLimit: 150 }));
    const items = [{ description: "Design", quantity: 1, unitPrice: 100 }];
    const q = await as((c) => sales.createInvoice(c, { type: "QUOTATION", customerId: cust.id, issueDate: day(), items, discount: 0, taxRate: 0, draft: false }));
    const i = await as((c) => sales.convertQuotation(c, q.id));
    expect(i.status).toBe("DRAFT");
    await expect(as((c) => sales.convertQuotation(c, q.id))).rejects.toThrow(/already converted/);
    await as((c) => sales.issue(c, i.id));
    await expect(as((c) => sales.createInvoice(c, { type: "INVOICE", customerId: cust.id, issueDate: day(), items, discount: 0, taxRate: 0, draft: false }))).rejects.toThrow(/credit limit/);
  });
  it("books foreign invoices and the exchange difference", async () => {
    const { as, cash } = await makeBusiness();
    await as((c) => fin.setRate(c, { currency: "USD", rate: 10, date: day(-5) }));
    await as((c) => fin.setRate(c, { currency: "USD", rate: 12, date: day() }));
    const cust = await as((c) => crm.createCustomer(c, { name: "Importer" }));
    const i = await as((c) => sales.createInvoice(c, { type: "INVOICE", customerId: cust.id, currency: "USD", issueDate: day(-3), items: [{ description: "Export", quantity: 1, unitPrice: 100 }], discount: 0, taxRate: 0, draft: false }));
    await as((c) => sales.recordPayment(c, { invoiceId: i.id, amount: 100, date: day(), ...pay(cash.id) }));
    await as(async (c) => {
      expect(await balance(c, cash.id)).toBe(1200);
      const pl = await rep.profitAndLoss(c, range);
      expect([pl.invoicedSales, pl.fx, pl.netProfit].map(Number)).toEqual([1000, 200, 1200]);
    });
  });
  it("receives purchase orders in parts at average cost", async () => {
    const { as } = await makeBusiness();
    const s = await as((c) => crm.createSupplier(c, { name: "Mill" }));
    const p = await as((c) => inv.createProduct(c, product));
    const po = await as((c) => inv.createPurchaseOrder(c, { supplierId: s.id, orderDate: day(-2), items: [{ productId: p.id, quantity: 10, unitCost: 80 }] }));
    const item = await as((c) => c.db.purchaseOrderItem.findFirstOrThrow());
    await as((c) => inv.receivePurchaseOrder(c, { orderId: po.id, date: day(), items: [{ itemId: item.id, quantity: 4 }] }));
    await expect(as((c) => inv.receivePurchaseOrder(c, { orderId: po.id, date: day(), items: [{ itemId: item.id, quantity: 7 }] }))).rejects.toThrow(/more than was ordered/);
    await as((c) => inv.receivePurchaseOrder(c, { orderId: po.id, date: day() }));
    await as(async (c) => {
      const x = await c.db.product.findFirstOrThrow();
      expect([x.quantity, x.costPrice].map(Number)).toEqual([20, 70]);
      expect((await c.db.purchaseOrder.findFirstOrThrow()).status).toBe("RECEIVED");
      expect((await rep.payables(c)).total.toNumber()).toBe(800);
      expect((await rep.profitAndLoss(c, range)).netProfit.toNumber()).toBe(0); // buying stock is not an expense
      expect((await inv.inventorySummary(c)).value.toNumber()).toBe(1400);
    });
    await as((c) => inv.adjustStock(c, { productId: p.id, countedQuantity: 18, note: "Damaged" }));
    await as(async (c) => expect((await rep.profitAndLoss(c, range)).netProfit.toNumber()).toBe(-140));
  });
});

it("pays payroll once and reports it as salaries", async () => {
  const { as, cash, cat } = await makeBusiness();
  const income = await cat("Sales");
  await as((c) => fin.recordTransaction(c, { kind: "INCOME", accountId: cash.id, amount: 5000, date: day(), categoryId: income.id, description: "x" }));
  await as((c) => people.createEmployee(c, { name: "Yaw", startDate: day(-300), salary: 1200, department: "Sales" }));
  const month = new Date(Date.UTC(day().getUTCFullYear(), day().getUTCMonth(), 1));
  const run = await as((c) => people.createPayroll(c, { month }));
  await expect(as((c) => people.createPayroll(c, { month }))).rejects.toThrow(/already exists/);
  const slip = await as((c) => c.db.payslip.findFirstOrThrow());
  await as((c) => people.updatePayslip(c, { id: slip.id, allowances: 100, deductions: 50 }));
  const r = await Promise.allSettled([1, 2].map(() => as((c) => people.payPayroll(c, { id: run.id, accountId: cash.id, date: day() }))));
  expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  await as(async (c) => { expect(await balance(c, cash.id)).toBe(3750); expect((await rep.profitAndLoss(c, range)).expenses).toMatchObject([{ name: "Salaries and wages" }]); });
});

it("raises each notification once and builds the dashboard", async () => {
  const { as } = await makeBusiness();
  const cust = await as((c) => crm.createCustomer(c, { name: "Late" }));
  await as((c) => inv.createProduct(c, { ...product, openingQuantity: 2 }));
  await as((c) => sales.createInvoice(c, { type: "INVOICE", customerId: cust.id, issueDate: day(-20), dueDate: day(-10), items: [{ description: "x", quantity: 1, unitPrice: 90 }], discount: 0, taxRate: 0, draft: false }));
  await as(refreshNotifications); await as(refreshNotifications);
  await as(async (c) => {
    expect((await c.db.notification.findMany()).map((n) => n.key.split(":")[0]).sort()).toEqual(["low", "overdue"]);
    const d = await rep.dashboard(c);
    if (!d.full) throw new Error("expected the full dashboard");
    const titles = rep.deriveInsights(d, "x", String).map((x) => x.title);
    expect(titles).toContain("1 overdue invoice"); expect(titles).toContain("1 product is running low");
  });
});
