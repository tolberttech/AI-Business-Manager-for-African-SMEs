import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { addDays, addMonths, daysBetween, monthEnd, monthStart } from "@/lib/dates";
import { D, pctChange, round2, sum, type Decimal } from "@/lib/money";
import { can } from "@/lib/permissions";
import { requireFeature, requirePermission, type Ctx } from "../context";
import { listAccounts } from "./finance";
import { inventorySummary } from "./inventory";
import { ISSUED, OPEN } from "./sales";

export interface Range { from: Date; to: Date }
export interface Line { name: string; amount: Decimal }

/** Net invoiced revenue (excluding tax) and cost of goods, in the business currency. */
async function trading(ctx: Ctx, { from, to }: Range) {
  const [r] = await ctx.db.$queryRaw<{ revenue: Decimal | null; tax: Decimal | null; docs: number }[]>(Prisma.sql`
    SELECT SUM(ROUND((total - "taxAmount") * "exchangeRate", 2)) AS revenue, SUM(ROUND("taxAmount" * "exchangeRate", 2)) AS tax, COUNT(*)::int AS docs
    FROM "Invoice" WHERE "businessId" = ${ctx.businessId} AND type IN ('INVOICE','SALE') AND status IN ('SENT','PARTIAL','PAID') AND "issueDate" BETWEEN ${from} AND ${to}`);
  const [c] = await ctx.db.$queryRaw<{ cogs: Decimal | null }[]>(Prisma.sql`
    SELECT SUM(ROUND(ii.quantity * ii."unitCost", 2)) AS cogs FROM "InvoiceItem" ii JOIN "Invoice" i ON i.id = ii."invoiceId"
    WHERE i."businessId" = ${ctx.businessId} AND i.type IN ('INVOICE','SALE') AND i.status IN ('SENT','PARTIAL','PAID') AND i."issueDate" BETWEEN ${from} AND ${to}`);
  return { revenue: D(r?.revenue), tax: D(r?.tax), docs: r?.docs ?? 0, cogs: D(c?.cogs) };
}

/**
 * Accrual profit and loss. Sales count when invoiced, bills when received, goods when sold.
 * Loan principal, transfers, opening balances and stock purchases are not profit or loss.
 */
export async function profitAndLoss(ctx: Ctx, range: Range) {
  requirePermission(ctx, "finance.view");
  const date = { gte: range.from, lte: range.to };
  const t = await trading(ctx, range);
  const cats = new Map((await ctx.db.category.findMany()).map((c) => [c.id, c.name]));
  const tx = await ctx.db.transaction.groupBy({ by: ["kind", "categoryId"], where: { kind: { in: ["INCOME", "EXPENSE", "PAYROLL"] }, date }, _sum: { baseAmount: true } });
  const bills = await ctx.db.bill.findMany({ where: { isInventory: false, voidedAt: null, billDate: date }, select: { categoryId: true, total: true, exchangeRate: true } });
  const adj = await ctx.db.stockMovement.findMany({ where: { type: "ADJUSTMENT", date }, select: { quantity: true, unitCost: true } });
  const fxIn = await ctx.db.payment.aggregate({ where: { date }, _sum: { fxDifference: true } });
  const fxOut = await ctx.db.billPayment.aggregate({ where: { date }, _sum: { fxDifference: true } });

  const group = (rows: Line[]) => {
    const m = new Map<string, Decimal>();
    for (const r of rows) m.set(r.name, (m.get(r.name) ?? D(0)).plus(r.amount));
    return [...m].map(([name, amount]) => ({ name, amount })).filter((x) => !x.amount.isZero()).sort((a, b) => b.amount.minus(a.amount).toNumber());
  };
  const name = (id: string | null) => (id && cats.get(id)) || "Uncategorised";
  const otherIncome = group(tx.filter((x) => x.kind === "INCOME").map((x) => ({ name: name(x.categoryId), amount: D(x._sum.baseAmount) })));
  const expenses = group([
    ...tx.filter((x) => x.kind !== "INCOME").map((x) => ({ name: x.kind === "PAYROLL" ? "Salaries and wages" : name(x.categoryId), amount: D(x._sum.baseAmount).neg() })),
    ...bills.map((b) => ({ name: name(b.categoryId), amount: round2(b.total.times(b.exchangeRate)) })),
  ]);
  const stockAdjustments = sum(adj.map((a) => round2(a.quantity.times(a.unitCost))));
  const fx = D(fxIn._sum.fxDifference).plus(D(fxOut._sum.fxDifference));

  const totalRevenue = t.revenue.plus(sum(otherIncome.map((x) => x.amount)));
  const grossProfit = totalRevenue.minus(t.cogs);
  const totalExpenses = sum(expenses.map((x) => x.amount));
  const netProfit = grossProfit.minus(totalExpenses).plus(stockAdjustments).plus(fx);
  return {
    ...range, currency: ctx.business.currency, invoicedSales: t.revenue, salesDocuments: t.docs, otherIncome, totalRevenue, cogs: t.cogs, grossProfit, expenses, totalExpenses,
    stockAdjustments, fx, netProfit, taxCollected: t.tax,
    netMargin: totalRevenue.isZero() ? null : netProfit.div(totalRevenue).times(100).toDecimalPlaces(1).toNumber(),
  };
}
export type ProfitAndLoss = Awaited<ReturnType<typeof profitAndLoss>>;

export async function cashFlow(ctx: Ctx, { from, to }: Range) {
  requirePermission(ctx, "finance.view");
  const opening = await ctx.db.transaction.aggregate({ where: { date: { lt: from } }, _sum: { baseAmount: true } });
  const rows = await ctx.db.transaction.groupBy({ by: ["kind"], where: { date: { gte: from, lte: to } }, _sum: { baseAmount: true } });
  const k = (...kinds: string[]) => sum(rows.filter((r) => kinds.includes(r.kind)).map((r) => r._sum.baseAmount));
  const lines: Line[] = [
    { name: "Received from customers", amount: k("INVOICE_PAYMENT") },
    { name: "Other income received", amount: k("INCOME") },
    { name: "Paid to suppliers", amount: k("BILL_PAYMENT") },
    { name: "Expenses paid", amount: k("EXPENSE") },
    { name: "Salaries paid", amount: k("PAYROLL") },
    { name: "Loan money received", amount: k("LOAN_IN") },
    { name: "Loan money paid out", amount: k("LOAN_OUT") },
    { name: "Opening balances added", amount: k("OPENING_BALANCE") },
    { name: "Currency conversion differences", amount: k("TRANSFER_IN", "TRANSFER_OUT") },
  ].filter((l) => !l.amount.isZero());
  const net = sum(lines.map((l) => l.amount));
  const open = D(opening._sum.baseAmount);
  return { from, to, currency: ctx.business.currency, opening: open, lines, net, closing: open.plus(net) };
}

const BUCKETS = ["Not yet due", "1–30 days late", "31–60 days late", "61–90 days late", "Over 90 days late"] as const;
const bucket = (due: Date | null, today: Date) => {
  const late = due ? daysBetween(due, today) : 0;
  return late <= 0 ? 0 : late <= 30 ? 1 : late <= 60 ? 2 : late <= 90 ? 3 : 4;
};

export async function receivables(ctx: Ctx) {
  requirePermission(ctx, "sales.view");
  const inv = await ctx.db.invoice.findMany({ where: OPEN, include: { customer: { select: { id: true, name: true, phone: true, email: true } } }, orderBy: { dueDate: "asc" } });
  const items = inv.map((i) => {
    const due = i.total.minus(i.amountPaid);
    return { id: i.id, number: i.number, customer: i.customer?.name ?? "Walk-in customer", customerId: i.customerId, currency: i.currency, due, baseDue: round2(due.times(i.exchangeRate)), dueDate: i.dueDate, daysLate: i.dueDate ? Math.max(0, daysBetween(i.dueDate, ctx.today)) : 0, bucket: bucket(i.dueDate, ctx.today) };
  });
  return aging(items);
}

export async function payables(ctx: Ctx) {
  requirePermission(ctx, "finance.view");
  const bills = (await ctx.db.bill.findMany({ where: { voidedAt: null }, include: { supplier: { select: { id: true, name: true } } }, orderBy: { dueDate: "asc" } })).filter((b) => b.amountPaid.lt(b.total));
  const items = bills.map((b) => {
    const due = b.total.minus(b.amountPaid);
    return { id: b.id, number: b.number, supplier: b.supplier?.name ?? b.description, description: b.description, currency: b.currency, due, baseDue: round2(due.times(b.exchangeRate)), dueDate: b.dueDate, daysLate: b.dueDate ? Math.max(0, daysBetween(b.dueDate, ctx.today)) : 0, bucket: bucket(b.dueDate, ctx.today) };
  });
  return aging(items);
}

function aging<T extends { baseDue: Decimal; bucket: number; daysLate: number }>(items: T[]) {
  return {
    items, total: sum(items.map((i) => i.baseDue)), overdue: sum(items.filter((i) => i.daysLate > 0).map((i) => i.baseDue)),
    buckets: BUCKETS.map((name, b) => ({ name, amount: sum(items.filter((i) => i.bucket === b).map((i) => i.baseDue)) })),
  };
}

export async function loansSummary(ctx: Ctx) {
  requirePermission(ctx, "finance.view");
  const loans = await ctx.db.loan.findMany({ orderBy: [{ outstanding: "desc" }, { startDate: "desc" }] });
  const { latestRates } = await import("./finance");
  const rates = await latestRates(ctx);
  const total = (d: string) => sum(loans.filter((l) => l.direction === d).map((l) => round2(l.outstanding.times(rates.get(l.currency) ?? 1))));
  return { loans, weOwe: total("BORROWED"), owedToUs: total("LENT") };
}

/** One row per month: revenue, expenses (including cost of goods) and net profit. */
export async function monthlyTrend(ctx: Ctx, months = 6) {
  const start = addMonths(monthStart(ctx.today), 1 - months);
  const out: { month: string; revenue: number; expenses: number; profit: number }[] = [];
  for (let i = 0; i < months; i++) {
    const m = addMonths(start, i);
    const pl = await profitAndLoss(ctx, { from: m, to: monthEnd(m) });
    out.push({ month: m.toISOString().slice(0, 7), revenue: pl.totalRevenue.toNumber(), expenses: pl.totalRevenue.minus(pl.netProfit).toNumber(), profit: pl.netProfit.toNumber() });
  }
  return out;
}

export async function topProducts(ctx: Ctx, { from, to }: Range, take = 10) {
  requirePermission(ctx, "sales.view");
  const rows = await ctx.db.$queryRaw<{ id: string; name: string; units: Decimal; revenue: Decimal; cost: Decimal }[]>(Prisma.sql`
    SELECT p.id, p.name, SUM(ii.quantity) AS units,
      SUM(ROUND(ii."lineTotal" * (1 - CASE WHEN i.subtotal > 0 THEN i.discount / i.subtotal ELSE 0 END) * i."exchangeRate", 2)) AS revenue,
      SUM(ROUND(ii.quantity * ii."unitCost", 2)) AS cost
    FROM "InvoiceItem" ii JOIN "Invoice" i ON i.id = ii."invoiceId" JOIN "Product" p ON p.id = ii."productId"
    WHERE i."businessId" = ${ctx.businessId} AND i.type IN ('INVOICE','SALE') AND i.status IN ('SENT','PARTIAL','PAID') AND i."issueDate" BETWEEN ${from} AND ${to}
    GROUP BY p.id, p.name ORDER BY revenue DESC LIMIT ${take}`);
  return rows.map((r) => ({ ...r, units: D(r.units), revenue: D(r.revenue), cost: D(r.cost), profit: D(r.revenue).minus(D(r.cost)) }));
}

export async function topCustomers(ctx: Ctx, { from, to }: Range, take = 10) {
  requirePermission(ctx, "sales.view");
  const rows = await ctx.db.$queryRaw<{ id: string; name: string; orders: number; revenue: Decimal }[]>(Prisma.sql`
    SELECT c.id, c.name, COUNT(*)::int AS orders, SUM(ROUND((i.total - i."taxAmount") * i."exchangeRate", 2)) AS revenue
    FROM "Invoice" i JOIN "Customer" c ON c.id = i."customerId"
    WHERE i."businessId" = ${ctx.businessId} AND i.type IN ('INVOICE','SALE') AND i.status IN ('SENT','PARTIAL','PAID') AND i."issueDate" BETWEEN ${from} AND ${to}
    GROUP BY c.id, c.name ORDER BY revenue DESC LIMIT ${take}`);
  return rows.map((r) => ({ ...r, revenue: D(r.revenue) }));
}

export async function salesSummary(ctx: Ctx, range: Range) {
  requirePermission(ctx, "sales.view");
  const t = await trading(ctx, range);
  const paid = await ctx.db.payment.groupBy({ by: ["method"], where: { date: { gte: range.from, lte: range.to }, invoice: ISSUED }, _count: true });
  return { ...range, currency: ctx.business.currency, documents: t.docs, netSales: t.revenue, tax: t.tax, averageSale: t.docs ? round2(t.revenue.div(t.docs)) : D(0), paymentsByMethod: paid.map((p) => ({ method: p.method, count: p._count })) };
}

/** Business plan: this period against the one before it, by line. */
export async function comparePeriods(ctx: Ctx, range: Range) {
  requireFeature(ctx, "advanced_reports");
  const len = daysBetween(range.from, range.to) + 1;
  const prevRange = { from: addDays(range.from, -len), to: addDays(range.from, -1) };
  const cur = await profitAndLoss(ctx, range);
  const prev = await profitAndLoss(ctx, prevRange);
  const row = (name: string, a: Decimal, b: Decimal) => ({ name, current: a, previous: b, change: pctChange(a, b) });
  return { range, previous: prevRange, rows: [row("Revenue", cur.totalRevenue, prev.totalRevenue), row("Cost of goods sold", cur.cogs, prev.cogs), row("Gross profit", cur.grossProfit, prev.grossProfit), row("Expenses", cur.totalExpenses, prev.totalExpenses), row("Net profit", cur.netProfit, prev.netProfit)] };
}

// ── Dashboard ───────────────────────────────────────────────────────────────

export interface Insight { level: "critical" | "warning" | "good" | "info"; title: string; detail: string; href: string }

export async function dashboard(ctx: Ctx) {
  const month = { from: monthStart(ctx.today), to: ctx.today };
  // Compare with the same number of days last month, so the first week isn't always "down".
  const lastStart = addMonths(month.from, -1);
  const lastEnd = monthEnd(lastStart);
  const sameDay = addDays(lastStart, ctx.today.getUTCDate() - 1);
  const prevRange = { from: lastStart, to: sameDay > lastEnd ? lastEnd : sameDay };

  const recv = await receivables(ctx);
  const inv = can(ctx.role, "inventory.view") ? await inventorySummary(ctx) : null;
  const sales = await salesSummary(ctx, month);
  if (!can(ctx.role, "finance.view")) return { full: false as const, month, sales, receivables: recv, inventory: inv };

  const pl = await profitAndLoss(ctx, month);
  const prev = await profitAndLoss(ctx, prevRange);
  const accounts = await listAccounts(ctx);
  const pay = await payables(ctx);
  const loans = await loansSummary(ctx);
  const cash = sum(accounts.map((a) => a.baseBalance));
  const trend = await monthlyTrend(ctx, 6);
  const { budgetStatus } = await import("./finance");
  const budgets = await budgetStatus(ctx);
  const change = { revenue: pctChange(pl.totalRevenue, prev.totalRevenue), expenses: pctChange(pl.totalExpenses, prev.totalExpenses), profit: pctChange(pl.netProfit, prev.netProfit) };
  return {
    full: true as const, month, sales, pl, prev, change, accounts, cash, receivables: recv, payables: pay, loans, inventory: inv, trend, budgets,
    unconverted: accounts.filter((a) => a.baseBalance === null).map((a) => a.name),
  };
}
export type FullDashboard = Extract<Awaited<ReturnType<typeof dashboard>>, { full: true }>;

/** Rule-based signals calculated directly from the records. No AI involved, so they are always exact. */
export function deriveInsights(d: FullDashboard, slug: string, m: (n: Decimal) => string): Insight[] {
  const out: Insight[] = [];
  const add = (level: Insight["level"], title: string, detail: string, path: string) => out.push({ level, title, detail, href: `/b/${slug}/${path}` });
  if (d.pl.netProfit.isNegative()) add("critical", "You are spending more than you earn this month", `Net loss so far: ${m(d.pl.netProfit.abs())}.`, "reports");
  if (d.receivables.overdue.gt(0)) {
    const n = d.receivables.items.filter((i) => i.daysLate > 0).length;
    add("warning", `${n} overdue ${n === 1 ? "invoice" : "invoices"}`, `Customers owe you ${m(d.receivables.overdue)} past the due date. Send reminders.`, "sales?type=INVOICE&status=OVERDUE");
  }
  const upcoming = sum(d.payables.items.filter((i) => i.dueDate && daysBetween(new Date(), i.dueDate) <= 30).map((i) => i.baseDue));
  if (upcoming.gt(0) && upcoming.gt(d.cash)) add("critical", "Bills due soon are larger than your cash", `${m(upcoming)} is due within 30 days and you hold ${m(d.cash)}.`, "money/bills");
  if (d.change.revenue !== null && d.change.revenue <= -15) add("warning", "Sales are falling", `Revenue is ${Math.abs(d.change.revenue)}% lower than at the same point last month.`, "reports");
  if (d.change.revenue !== null && d.change.revenue >= 15) add("good", "Sales are growing", `Revenue is ${d.change.revenue}% higher than at the same point last month.`, "reports");
  if (d.change.expenses !== null && d.change.expenses >= 25 && d.pl.totalExpenses.gt(d.prev.totalExpenses)) add("warning", "Expenses are rising quickly", `Up ${d.change.expenses}% on the same point last month${d.pl.expenses[0] ? `. The largest is ${d.pl.expenses[0].name} (${m(d.pl.expenses[0].amount)})` : ""}.`, "reports");
  for (const b of d.budgets.filter((b) => b.usedPct >= 90).slice(0, 2)) add(b.usedPct > 100 ? "critical" : "warning", `${b.category} budget ${b.usedPct > 100 ? "exceeded" : b.usedPct === 100 ? "used up" : "almost used"}`, `${b.usedPct}% of ${m(b.budget)} spent.`, "money/budgets");
  if (d.inventory?.lowStock.length) add("warning", `${d.inventory.lowStock.length} ${d.inventory.lowStock.length === 1 ? "product is" : "products are"} running low`, d.inventory.lowStock.slice(0, 3).map((p) => p.name).join(", "), "inventory?low=1");
  return out.slice(0, 6);
}
