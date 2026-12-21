import "server-only";
import { z } from "zod";
import { monthStart } from "@/lib/dates";
import { fmtDate, money, qty, titleCase } from "@/lib/format";
import { can, hasFeature, type Feature, type Permission } from "@/lib/permissions";
import { zCurrency, zDate, zId, zMoney0, zMonth, zQty, zText } from "@/lib/validation";
import type { Ctx } from "../context";
import { AppError, notFound } from "../errors";
import * as crm from "../services/crm";
import * as fin from "../services/finance";
import * as inv from "../services/inventory";
import { sendInvoiceEmail } from "../services/jobs";
import * as people from "../services/people";
import * as rep from "../services/reports";
import * as sales from "../services/sales";
import { DocumentInput, saveDocument } from "../services/workspace";
import type { ToolSpec } from "./types";
import { evaluate } from "./grounding";

export interface Tool<S extends z.ZodType = z.ZodType> {
  name: string;
  /** What the user sees while it runs and under the answer. */
  label: string;
  description: string;
  schema: S;
  permission?: Permission;
  feature?: Feature;
  /** read: runs. write: runs, audited, easily undone. confirm: the user must approve it first. */
  mode: "read" | "write" | "confirm";
  /** Has effects outside the database, so it can't be rehearsed in a rolled-back transaction. */
  external?: boolean;
  run(ctx: Ctx, input: z.output<S>): Promise<unknown>;
  /** The approval text. Built from the database, never from the model's words. */
  summary?(ctx: Ctx, input: z.output<S>): Promise<string>;
}
const tool = <S extends z.ZodType>(t: Tool<S>) => t as unknown as Tool;

const Period = z.object({ from: zDate.describe("First day, YYYY-MM-DD"), to: zDate.describe("Last day, YYYY-MM-DD") });
const Empty = z.object({});
const Query = z.object({ query: z.string().max(80).optional().describe("Part of the name, phone, SKU or email") });
const d = (x: Date | null | undefined) => (x ? x.toISOString().slice(0, 10) : null);

const accName = async (ctx: Ctx, id: string) => {
  const a = await ctx.db.financialAccount.findUnique({ where: { id } });
  if (!a) throw notFound("Account");
  return a;
};
const invoiceOf = async (ctx: Ctx, id: string) => {
  const i = await ctx.db.invoice.findUnique({ where: { id }, include: { customer: true } });
  if (!i) throw notFound("Invoice");
  return i;
};
const productOf = async (ctx: Ctx, id: string) => {
  const p = await ctx.db.product.findUnique({ where: { id } });
  if (!p) throw notFound("Product");
  return p;
};
const invoiceBrief = (i: { id: string; number: string; type: string; status: string; currency: string; total: unknown; amountPaid: unknown; issueDate: Date; dueDate: Date | null; customer?: { name: string } | null }) =>
  ({ id: i.id, number: i.number, type: i.type, status: i.status, customer: i.customer?.name ?? "Walk-in customer", currency: i.currency, total: i.total, amountPaid: i.amountPaid, issueDate: d(i.issueDate), dueDate: d(i.dueDate) });

const DocItems = z.array(z.object({ productId: zId.optional().describe("From list_products, when it is a stocked product"), description: zText(300), quantity: zQty, unitPrice: zMoney0 })).min(1).max(100);
const DocBase = z.object({
  customerId: zId.describe("From find_customers"), issueDate: zDate, dueDate: zDate.optional().describe("Due date, or 'valid until' for quotations"), currency: zCurrency.optional(),
  items: DocItems, discount: zMoney0.default(0), taxRate: z.number().min(0).max(100).optional().describe("Omit to use the business default"), notes: zText(1000).optional(),
});

export const TOOLS: Tool[] = [
  // ── Reading ──
  tool({
    name: "get_business_overview", label: "Business overview", mode: "read", permission: "finance.view", schema: Empty,
    description: "This month so far: revenue, expenses, net profit, cash, debts, stock warnings, and change against the same days last month. Start here for general questions about how the business is doing.",
    async run(ctx) {
      const o = await rep.dashboard(ctx);
      if (!o.full) return o;
      return {
        period: { from: d(o.month.from), to: d(o.month.to) }, currency: ctx.business.currency, revenue: o.pl.totalRevenue, costOfGoods: o.pl.cogs, expenses: o.pl.totalExpenses, netProfit: o.pl.netProfit, netMarginPercent: o.pl.netMargin,
        sameDaysLastMonth: { revenue: o.prev.totalRevenue, expenses: o.prev.totalExpenses, netProfit: o.prev.netProfit }, changePercent: o.change, cash: o.cash, accountsWithoutExchangeRate: o.unconverted,
        customersOweUs: o.receivables.total, overdueFromCustomers: o.receivables.overdue, weOweSuppliers: o.payables.total, loansWeOwe: o.loans.weOwe, loansOwedToUs: o.loans.owedToUs,
        largestExpenses: o.pl.expenses.slice(0, 5), stockValue: o.inventory?.value, lowStock: o.inventory?.lowStock.slice(0, 10).map((p) => ({ name: p.name, quantity: p.quantity, reorderLevel: p.reorderLevel })),
        budgets: o.budgets.map(({ category, budget, spent, usedPct }) => ({ category, budget, spent, usedPercent: usedPct })),
      };
    },
  }),
  tool({
    name: "get_profit_and_loss", label: "Profit and loss", mode: "read", permission: "finance.view", schema: Period, description: "Profit and loss for a period with revenue, cost of goods, expenses by category and net profit.",
    run: async (ctx, i) => ({ ...(await rep.profitAndLoss(ctx, i)), from: d(i.from), to: d(i.to) }),
  }),
  tool({
    name: "get_cash_flow", label: "Cash flow", mode: "read", permission: "finance.view", schema: Period, description: "Money in and out for a period, with opening and closing cash.",
    run: async (ctx, i) => ({ ...(await rep.cashFlow(ctx, i)), from: d(i.from), to: d(i.to) }),
  }),
  tool({
    name: "get_monthly_trend", label: "Monthly trend", mode: "read", permission: "finance.view", schema: z.object({ months: z.number().int().min(2).max(12).default(6) }), description: "Revenue, total costs and profit per month. Use for growth, decline and seasonal patterns. The last month is still in progress.",
    run: async (ctx, i) => ({ currency: ctx.business.currency, today: d(ctx.today), months: await rep.monthlyTrend(ctx, i.months) }),
  }),
  tool({
    name: "get_accounts", label: "Account balances", mode: "read", permission: "finance.view", schema: Empty, description: "Cash, bank and mobile money accounts with IDs and current balances.",
    run: async (ctx) => (await fin.listAccounts(ctx)).map((a) => ({ id: a.id, name: a.name, type: a.type, purpose: a.purpose, currency: a.currency, balance: a.balance, inBusinessCurrency: a.baseBalance })),
  }),
  tool({
    name: "list_transactions", label: "Transactions", mode: "read", permission: "finance.view", description: "Individual money movements, newest first (up to 50). Negative amounts are money out.",
    schema: z.object({ from: zDate.optional(), to: zDate.optional(), query: z.string().max(80).optional(), kind: z.enum(["INCOME", "EXPENSE", "INVOICE_PAYMENT", "BILL_PAYMENT", "PAYROLL", "LOAN_IN", "LOAN_OUT"]).optional() }),
    async run(ctx, i) {
      const r = await fin.listTransactions(ctx, { from: i.from, to: i.to, q: i.query, kind: i.kind, take: 50 });
      return { totalMatching: r.total, transactions: r.rows.map((t) => ({ id: t.id, date: d(t.date), kind: t.kind, amount: t.amount, currency: t.currency, account: t.account.name, category: t.category?.name, description: t.description })) };
    },
  }),
  tool({
    name: "list_categories", label: "Categories", mode: "read", permission: "finance.view", schema: Empty, description: "Income and expense categories with IDs. Call before recording income or an expense.",
    run: async (ctx) => (await ctx.db.category.findMany({ orderBy: { name: "asc" } })).map((c) => ({ id: c.id, name: c.name, type: c.type })),
  }),
  tool({
    name: "get_receivables", label: "Customer debts", mode: "read", permission: "sales.view", schema: Empty, description: "Unpaid invoices: who owes money, how much and how late.",
    async run(ctx) { const r = await rep.receivables(ctx); return { currency: ctx.business.currency, total: r.total, overdue: r.overdue, buckets: r.buckets, invoices: r.items.slice(0, 50).map((i) => ({ id: i.id, number: i.number, customer: i.customer, customerId: i.customerId, due: i.due, currency: i.currency, dueDate: d(i.dueDate), daysLate: i.daysLate })) }; },
  }),
  tool({
    name: "get_payables", label: "Bills to pay", mode: "read", permission: "finance.view", schema: Empty, description: "Unpaid supplier bills and loans.",
    async run(ctx) {
      const r = await rep.payables(ctx), l = await rep.loansSummary(ctx);
      return { currency: ctx.business.currency, totalBills: r.total, overdueBills: r.overdue, bills: r.items.slice(0, 50).map((b) => ({ id: b.id, number: b.number, supplier: b.supplier, due: b.due, currency: b.currency, dueDate: d(b.dueDate), daysLate: b.daysLate })), loansWeOwe: l.weOwe, loansOwedToUs: l.owedToUs, loans: l.loans.filter((x) => x.outstanding.gt(0)).map((x) => ({ direction: x.direction, counterparty: x.counterparty, outstanding: x.outstanding, currency: x.currency, dueDate: d(x.dueDate) })) };
    },
  }),
  tool({
    name: "get_budgets", label: "Budgets", mode: "read", permission: "finance.view", schema: z.object({ month: zMonth.optional() }), description: "Budget against actual spending by category for a month (YYYY-MM, default this month).",
    run: async (ctx, i) => (await fin.budgetStatus(ctx, i.month ?? monthStart(ctx.today))).map(({ category, budget, spent, remaining, usedPct }) => ({ category, budget, spent, remaining, usedPercent: usedPct })),
  }),
  tool({
    name: "get_sales_summary", label: "Sales summary", mode: "read", permission: "sales.view", schema: Period, description: "Sales for a period: net sales, number of documents, average sale, top products and top customers.",
    run: async (ctx, i) => ({ ...(await rep.salesSummary(ctx, i)), from: d(i.from), to: d(i.to), topProducts: (await rep.topProducts(ctx, i)).map((p) => ({ name: p.name, units: p.units, revenue: p.revenue, ...(can(ctx.role, "finance.view") ? { profit: p.profit } : {}) })), topCustomers: (await rep.topCustomers(ctx, i)).map((c) => ({ name: c.name, orders: c.orders, revenue: c.revenue })) }),
  }),
  tool({
    name: "list_invoices", label: "Invoices", mode: "read", permission: "sales.view", description: "Find invoices, quotations and direct sales by number, customer or status.",
    schema: z.object({ type: z.enum(["INVOICE", "QUOTATION", "SALE"]).optional(), status: z.enum(["DRAFT", "SENT", "PARTIAL", "PAID", "VOID", "OVERDUE", "OPEN"]).optional(), query: z.string().max(80).optional() }),
    async run(ctx, i) { const r = await sales.listInvoices(ctx, { type: i.type, status: i.status, q: i.query, take: 30 }); return { totalMatching: r.total, documents: r.rows.map(invoiceBrief) }; },
  }),
  tool({
    name: "get_invoice", label: "Invoice details", mode: "read", permission: "sales.view", schema: z.object({ id: zId }), description: "One invoice, quotation or sale with its items and payments.",
    async run(ctx, i) { const x = await sales.getInvoice(ctx, i.id); return { ...invoiceBrief(x), subtotal: x.subtotal, discount: x.discount, tax: x.taxAmount, items: x.items.map((l) => ({ description: l.description, quantity: l.quantity, unitPrice: l.unitPrice, lineTotal: l.lineTotal })), payments: x.payments.map((p) => ({ receipt: p.receiptNumber, amount: p.amount, date: d(p.date), method: p.method })) }; },
  }),
  tool({
    name: "find_customers", label: "Customers", mode: "read", permission: "contacts.view", schema: Query, description: "Customers with IDs, contacts and what they owe.",
    run: async (ctx, i) => (await crm.listCustomers(ctx, i.query)).slice(0, 40).map((c) => ({ id: c.id, name: c.name, phone: c.phone, email: c.email, owes: c.balance, creditLimit: c.creditLimit })),
  }),
  tool({
    name: "find_suppliers", label: "Suppliers", mode: "read", permission: "contacts.view", schema: Query, description: "Suppliers with IDs, contacts and what you owe them.",
    run: async (ctx, i) => (await crm.listSuppliers(ctx, i.query)).slice(0, 40).map((s) => ({ id: s.id, name: s.name, phone: s.phone, email: s.email, weOwe: s.owed, totalPurchased: s.purchased })),
  }),
  tool({
    name: "list_products", label: "Products", mode: "read", permission: "inventory.view", feature: "inventory", schema: Query, description: "Products with IDs, prices and stock.",
    run: async (ctx, i) => (await inv.listProducts(ctx, i.query)).slice(0, 60).map((p) => ({ id: p.id, name: p.name, sku: p.sku, unit: p.unit, salePrice: p.salePrice, ...(can(ctx.role, "finance.view") ? { averageCost: p.costPrice } : {}), quantity: p.isService ? null : p.quantity, reorderLevel: p.reorderLevel })),
  }),
  tool({
    name: "get_inventory_report", label: "Inventory report", mode: "read", permission: "inventory.view", feature: "inventory", schema: Empty, description: "Stock value, low stock, and fast- and slow-moving products over the last 90 days.",
    async run(ctx) { const s = await inv.inventorySummary(ctx), a = await inv.stockMovementAnalysis(ctx); return { currency: ctx.business.currency, products: s.products, stockValueAtCost: s.value, stockValueAtSalePrice: s.retailValue, outOfStock: s.outOfStock, lowStock: s.lowStock.map((p) => ({ name: p.name, quantity: p.quantity, reorderLevel: p.reorderLevel })), movement: a.slice(0, 60).map((x) => ({ name: x.name, speed: x.speed, unitsSold90Days: x.unitsSold, inStock: x.quantity, daysOfStockLeft: x.daysLeft, value: x.value })) }; },
  }),
  tool({
    name: "list_employees", label: "Employees", mode: "read", permission: "hr.view", feature: "hr", schema: Empty, description: "Active employees with IDs, roles and departments, plus their last three months of attendance, tasks and ratings.",
    async run(ctx) { const e = await people.listEmployees(ctx), p = await people.performanceSummary(ctx); return e.map((x) => { const s = p.find((y) => y.id === x.id); return { id: x.id, name: x.name, jobTitle: x.jobTitle, department: x.department?.name, monthlySalary: x.salary, attendancePercent: s?.attendancePct, daysLate: s?.late, daysAbsent: s?.absent, tasksDone: s?.tasksDone, tasksAssigned: s?.tasksTotal, averageRating: s?.averageRating }; }); },
  }),
  tool({
    name: "list_tasks", label: "Tasks", mode: "read", permission: "tasks.view", schema: z.object({ status: z.enum(["TODO", "IN_PROGRESS", "DONE"]).optional() }), description: "Tasks with assignee and due date.",
    run: async (ctx, i) => (await people.listTasks(ctx, i)).slice(0, 60).map((t) => ({ id: t.id, title: t.title, status: t.status, assignee: t.employee?.name, dueDate: d(t.dueDate) })),
  }),
  tool({
    name: "calculate", label: "Calculation", mode: "read", schema: z.object({ expression: z.string().max(500).describe("For example (1200.50 - 300) / 1200.50 * 100") }), description: "Exact arithmetic. Use it for any figure that isn't directly in a tool result, such as sums, differences, percentages and forecasts.",
    run: async (_ctx, i) => ({ expression: i.expression, result: evaluate(i.expression).toDecimalPlaces(4).toString() }),
  }),

  // ── Low-risk writing: runs immediately ──
  tool({
    name: "create_customer", label: "Add customer", mode: "write", permission: "contacts.manage", schema: crm.CustomerInput, description: "Add a customer. Check find_customers first to avoid duplicates.",
    run: async (ctx, i) => { const c = await crm.createCustomer(ctx, i); return { created: true, id: c.id, name: c.name }; },
  }),
  tool({
    name: "create_follow_up", label: "Schedule follow-up", mode: "write", permission: "contacts.manage", schema: crm.FollowUpInput, description: "Schedule a reminder to contact a customer.",
    run: async (ctx, i) => { await crm.createFollowUp(ctx, i); return { created: true }; },
  }),
  tool({
    name: "create_task", label: "Create task", mode: "write", permission: "tasks.manage", schema: people.TaskInput, description: "Create a task, optionally for an employee.",
    run: async (ctx, i) => { const t = await people.createTask(ctx, i); return { created: true, id: t.id }; },
  }),
  tool({
    name: "save_document", label: "Save document", mode: "write", permission: "documents.manage", schema: DocumentInput, description: "Save a business letter, marketing plan, customer message or report so the user can edit it and download it as a PDF. Write the full final text in `content`.",
    run: async (ctx, i) => { const x = await saveDocument(ctx, i); return { saved: true, title: x.title, link: `/b/${ctx.business.slug}/documents/${x.id}` }; },
  }),
  tool({
    name: "create_quotation", label: "Create quotation", mode: "write", permission: "sales.manage", schema: DocBase, description: "Create a quotation. It doesn't affect stock or accounts.",
    run: async (ctx, i) => { const x = await sales.createInvoice(ctx, { ...i, type: "QUOTATION", draft: false }); return { created: true, ...invoiceBrief(x), link: `/b/${ctx.business.slug}/sales/${x.id}` }; },
  }),
  tool({
    name: "create_invoice_draft", label: "Create draft invoice", mode: "write", permission: "sales.manage", schema: DocBase, description: "Create a DRAFT invoice for the user to check. It isn't official and doesn't take stock until it is issued with issue_invoice.",
    run: async (ctx, i) => { const x = await sales.createInvoice(ctx, { ...i, type: "INVOICE", draft: true }); return { created: true, ...invoiceBrief(x), link: `/b/${ctx.business.slug}/sales/${x.id}` }; },
  }),

  // ── Money, stock, deletions and outside messages: the user must confirm ──
  tool({
    name: "record_income_or_expense", label: "Record income or expense", mode: "confirm", permission: "finance.manage", schema: fin.TransactionInput.omit({ receiptFileId: true }),
    description: "Record money received (not from an invoice) or money spent. Needs IDs from get_accounts and list_categories.",
    summary: async (ctx, i) => { const a = await accName(ctx, i.accountId); const c = await ctx.db.category.findUnique({ where: { id: i.categoryId } }); return `Record ${i.kind.toLowerCase()} of ${money(i.amount, a.currency)} (${c?.name ?? "unknown category"}) ${i.kind === "INCOME" ? "into" : "from"} ${a.name} on ${fmtDate(i.date)}: ${i.description}`; },
    run: async (ctx, i) => { const t = await fin.recordTransaction(ctx, i); return `Recorded ${i.kind.toLowerCase()} of ${money(i.amount, t.currency)}.`; },
  }),
  tool({
    name: "record_sale", label: "Record sale", mode: "confirm", permission: "sales.manage", description: "Record a direct sale that was paid in full on the spot. Takes stock out and adds the money.",
    schema: DocBase.omit({ dueDate: true }).extend({ customerId: zId.optional(), payment: z.object({ accountId: zId, method: z.enum(["CASH", "BANK_TRANSFER", "MOBILE_MONEY", "OTHER"]), reference: zText(100).optional() }) }),
    summary: async (ctx, i) => { const a = await accName(ctx, i.payment.accountId); const { computeTotals } = await import("@/lib/money"); const t = computeTotals(i.items, i.discount, i.taxRate ?? ctx.business.taxRate); return `Record a paid sale of ${money(t.total, i.currency ?? ctx.business.currency)} into ${a.name} on ${fmtDate(i.issueDate)}: ${i.items.map((x) => `${qty(x.quantity)} × ${x.description}`).join(", ")}`; },
    run: async (ctx, i) => { const x = await sales.createInvoice(ctx, { ...i, type: "SALE", draft: false }); return `Sale ${x.number} for ${money(x.total, x.currency)} recorded.`; },
  }),
  tool({
    name: "issue_invoice", label: "Issue invoice", mode: "confirm", permission: "sales.manage", schema: z.object({ invoiceId: zId }), description: "Make a draft invoice official. Takes stock out and counts as revenue.",
    summary: async (ctx, i) => { const x = await invoiceOf(ctx, i.invoiceId); return `Issue ${x.number} to ${x.customer?.name} for ${money(x.total, x.currency)}`; },
    run: async (ctx, i) => { const x = await sales.issue(ctx, i.invoiceId); return `${x.number} has been issued.`; },
  }),
  tool({
    name: "record_invoice_payment", label: "Record payment", mode: "confirm", permission: "sales.manage", schema: sales.PaymentInput, description: "Record money a customer paid against an invoice. Creates a receipt.",
    summary: async (ctx, i) => { const x = await invoiceOf(ctx, i.invoiceId), a = await accName(ctx, i.accountId); return `Record payment of ${money(i.amount, x.currency)} for ${x.number}${x.customer ? ` from ${x.customer.name}` : ""} into ${a.name} on ${fmtDate(i.date)} (${titleCase(i.method)})`; },
    run: async (ctx, i) => { const p = await sales.recordPayment(ctx, i); const x = await invoiceOf(ctx, i.invoiceId); return `Payment recorded. Receipt ${p.receiptNumber}. ${money(x.total.minus(x.amountPaid), x.currency)} is still due on ${x.number}.`; },
  }),
  tool({
    name: "transfer_money", label: "Transfer between accounts", mode: "confirm", permission: "finance.manage", schema: fin.TransferInput, description: "Record moving money between the business's own accounts. This only updates records; it doesn't move real money.",
    summary: async (ctx, i) => { const a = await accName(ctx, i.fromAccountId), b = await accName(ctx, i.toAccountId); return `Record a transfer of ${money(i.fromAmount, a.currency)} from ${a.name} to ${b.name}${i.toAmount && a.currency !== b.currency ? ` (${money(i.toAmount, b.currency)} received)` : ""} on ${fmtDate(i.date)}`; },
    run: async (ctx, i) => { await fin.createTransfer(ctx, i); return "Transfer recorded."; },
  }),
  tool({
    name: "pay_bill", label: "Record bill payment", mode: "confirm", permission: "finance.manage", schema: fin.BillPaymentInput, description: "Record paying a supplier bill from an account.",
    summary: async (ctx, i) => { const b = await ctx.db.bill.findUnique({ where: { id: i.billId }, include: { supplier: true } }); if (!b) throw notFound("Bill"); const a = await accName(ctx, i.accountId); return `Record payment of ${money(i.amount, b.currency)} for bill ${b.number}${b.supplier ? ` to ${b.supplier.name}` : ""} from ${a.name} on ${fmtDate(i.date)}`; },
    run: async (ctx, i) => { await fin.payBill(ctx, i); return "Bill payment recorded."; },
  }),
  tool({
    name: "receive_stock", label: "Receive stock", mode: "confirm", permission: "inventory.manage", feature: "inventory", schema: inv.ReceiveInput, description: "Record stock that arrived without a purchase order.",
    summary: async (ctx, i) => { const p = await productOf(ctx, i.productId); const a = i.accountId && i.payment === "PAID" ? await accName(ctx, i.accountId) : null; return `Receive ${qty(i.quantity)} ${p.unit} of ${p.name} at ${money(i.unitCost, ctx.business.currency)} each on ${fmtDate(i.date)}, ${a ? `paid from ${a.name}` : i.payment === "OWED" ? "to pay later" : "no payment"}`; },
    run: async (ctx, i) => { const p = await inv.receiveStock(ctx, i); return `Stock received. ${p.name} now has ${qty(p.quantity)} ${p.unit}.`; },
  }),
  tool({
    name: "adjust_stock", label: "Adjust stock", mode: "confirm", permission: "inventory.manage", feature: "inventory", schema: inv.AdjustInput, description: "Correct a product's stock to a counted quantity (damage, loss, count).",
    summary: async (ctx, i) => { const p = await productOf(ctx, i.productId); return `Change stock of ${p.name} from ${qty(p.quantity)} to ${qty(i.countedQuantity)}: ${i.note}`; },
    run: async (ctx, i) => { const p = await inv.adjustStock(ctx, i); return `${p.name} now has ${qty(p.quantity)} ${p.unit}.`; },
  }),
  tool({
    name: "create_purchase_order", label: "Create purchase order", mode: "confirm", permission: "inventory.manage", feature: "purchasing", schema: inv.PurchaseOrderInput, description: "Create a purchase order for a supplier.",
    summary: async (ctx, i) => { const s = await ctx.db.supplier.findUnique({ where: { id: i.supplierId } }); if (!s) throw notFound("Supplier"); const names = await Promise.all(i.items.map(async (x) => `${qty(x.quantity)} × ${(await productOf(ctx, x.productId)).name} at ${money(x.unitCost, i.currency ?? ctx.business.currency)}`)); return `Order from ${s.name}: ${names.join(", ")}`; },
    run: async (ctx, i) => { const p = await inv.createPurchaseOrder(ctx, i); return `Purchase order ${p.number} for ${money(p.total, p.currency)} created.`; },
  }),
  tool({
    name: "void_invoice", label: "Void document", mode: "confirm", permission: "records.delete", schema: z.object({ invoiceId: zId }), description: "Cancel an invoice, quotation or sale permanently and return its goods to stock.",
    summary: async (ctx, i) => { const x = await invoiceOf(ctx, i.invoiceId); return `Void ${x.number} (${money(x.total, x.currency)}). This cannot be undone.`; },
    run: async (ctx, i) => { await sales.voidInvoice(ctx, i.invoiceId); return "The document has been voided."; },
  }),
  tool({
    name: "delete_transaction", label: "Delete transaction", mode: "confirm", permission: "records.delete", schema: z.object({ transactionId: zId }), description: "Permanently delete an income or expense record.",
    summary: async (ctx, i) => { const t = await ctx.db.transaction.findUnique({ where: { id: i.transactionId } }); if (!t) throw notFound("Transaction"); return `Permanently delete ${t.kind.toLowerCase().replace(/_/g, " ")} of ${money(t.amount.abs(), t.currency)} on ${fmtDate(t.date)}: ${t.description}`; },
    run: async (ctx, i) => { await fin.deleteTransaction(ctx, i.transactionId); return "The transaction has been deleted."; },
  }),
  tool({
    name: "email_invoice", label: "Email customer", mode: "confirm", external: true, permission: "sales.manage", schema: z.object({ invoiceId: zId, kind: z.enum(["document", "reminder"]) }), description: "Email an invoice, quotation or payment reminder to the customer with the PDF attached.",
    summary: async (ctx, i) => { const x = await invoiceOf(ctx, i.invoiceId); if (!x.customer?.email) throw new AppError("This customer has no email address."); return `Email ${i.kind === "reminder" ? "a payment reminder for" : ""} ${x.number} to ${x.customer.name} (${x.customer.email})`.replace("  ", " "); },
    run: async (ctx, i) => { await sendInvoiceEmail(ctx, i.invoiceId, i.kind); return "The email was sent."; },
  }),
];

const byName = new Map(TOOLS.map((t) => [t.name, t]));
export const getTool = (name: string) => byName.get(name);
export const allowed = (ctx: Pick<Ctx, "role" | "plan">, t: Tool) => (!t.permission || can(ctx.role, t.permission)) && (!t.feature || hasFeature(ctx.plan, t.feature));

const schemas = new Map<string, Record<string, unknown>>();
export function toolSpecs(ctx: Pick<Ctx, "role" | "plan">): ToolSpec[] {
  return TOOLS.filter((t) => allowed(ctx, t)).map((t) => {
    let s = schemas.get(t.name);
    if (!s) {
      s = z.toJSONSchema(t.schema, { io: "input" }) as Record<string, unknown>;
      delete s.$schema;
      schemas.set(t.name, s);
    }
    return { name: t.name, description: t.description + (t.mode === "confirm" ? " The user must confirm before it happens." : ""), parameters: s };
  });
}
