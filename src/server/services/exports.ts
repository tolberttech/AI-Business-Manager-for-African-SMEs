import "server-only";
import ExcelJS from "exceljs";
import { addDays, addMonths, monthEnd, monthStart, parseDate } from "@/lib/dates";
import { fmtDate, money, qty, titleCase } from "@/lib/format";
import type { Decimal } from "@/lib/money";
import type { Ctx } from "../context";
import { requireFeature, requirePermission } from "../context";
import { listTransactionsForExport } from "./finance";
import { inventorySummary, stockMovementAnalysis } from "./inventory";
import { reportPdf } from "./pdf";
import { cashFlow, comparePeriods, payables, profitAndLoss, receivables, salesSummary, topCustomers, topProducts, type Range } from "./reports";

type Kind = "text" | "money" | "qty" | "percent" | "date";
type Cell = string | number | Decimal | Date | null;
export interface Column { label: string; kind?: Kind; width?: number }
export interface Row { cells: Cell[]; bold?: boolean; currency?: string }
export interface Section { heading: string; note?: string; cols: Column[]; rows: Row[] }
export interface Report { title: string; subtitle: string; currency: string; sections: Section[] }

export const REPORTS = {
  profit: { label: "Profit and loss", dated: true }, cashflow: { label: "Cash flow", dated: true }, sales: { label: "Sales", dated: true },
  receivables: { label: "Customers owe you", dated: false }, payables: { label: "You owe", dated: false }, inventory: { label: "Inventory", dated: false },
  comparison: { label: "Profitability", dated: true }, transactions: { label: "Transactions", dated: true },
} as const;
export type ReportKind = keyof typeof REPORTS;
export const isReport = (k: string | undefined): k is ReportKind => !!k && Object.hasOwn(REPORTS, k);

export const PERIODS = { month: "This month", last_month: "Last month", quarter: "Last 3 months", year: "This year", custom: "Custom dates" } as const;
export function resolveRange(today: Date, sp: { period?: string; from?: string; to?: string }): Range & { period: keyof typeof PERIODS } {
  const day = (s?: string) => { const d = /^\d{4}-\d{2}-\d{2}$/.test(s ?? "") ? parseDate(s!) : null; return d && !Number.isNaN(d.getTime()) ? d : null; };
  if (sp.period === "custom" || (!sp.period && sp.from)) {
    const from = day(sp.from) ?? monthStart(today), to = day(sp.to) ?? today;
    // Longer ranges would load too much at once.
    if (from <= to) return { period: "custom", from: from < addDays(to, -1100) ? addDays(to, -1100) : from, to };
  }
  if (sp.period === "last_month") { const from = addMonths(monthStart(today), -1); return { period: "last_month", from, to: monthEnd(from) }; }
  if (sp.period === "quarter") return { period: "quarter", from: addMonths(monthStart(today), -2), to: today };
  if (sp.period === "year") return { period: "year", from: new Date(Date.UTC(today.getUTCFullYear(), 0, 1)), to: today };
  return { period: "month", from: monthStart(today), to: today };
}

/** One definition per report, used by the page, the PDF and the spreadsheet, so they always agree. */
export async function buildReport(ctx: Ctx, kind: ReportKind, range: Range): Promise<Report> {
  const currency = ctx.business.currency;
  const period = `${fmtDate(range.from)} to ${fmtDate(range.to)}`;
  const make = (sections: Section[], subtitle: string = REPORTS[kind].dated ? period : `As of ${fmtDate(ctx.today)}`): Report => ({ title: REPORTS[kind].label, subtitle, currency, sections });
  const two: Column[] = [{ label: "", width: 3 }, { label: `Amount (${currency})`, kind: "money", width: 1.4 }];
  const line = (name: string, v: Decimal, bold = false): Row => ({ cells: [name, v], bold });

  switch (kind) {
    case "profit": {
      const p = await profitAndLoss(ctx, range);
      return make([
        { heading: "Revenue", cols: two, rows: [line("Sales", p.invoicedSales), ...p.otherIncome.map((x) => line(x.name, x.amount)), line("Total revenue", p.totalRevenue, true)] },
        { heading: "Gross profit", cols: two, rows: [line("Cost of goods sold", p.cogs.neg()), line("Gross profit", p.grossProfit, true)] },
        { heading: "Expenses", cols: two, rows: [...p.expenses.map((x) => line(x.name, x.amount)), line("Total expenses", p.totalExpenses, true)] },
        { heading: "Result", note: `Sales tax is not revenue. ${money(p.taxCollected, currency)} was charged on sales in this period.`, cols: two, rows: [...(p.stockAdjustments.isZero() ? [] : [line("Stock gains and losses", p.stockAdjustments)]), ...(p.fx.isZero() ? [] : [line("Exchange rate differences", p.fx)]), line("Net profit", p.netProfit, true)] },
      ]);
    }
    case "cashflow": {
      const c = await cashFlow(ctx, range);
      return make([{ heading: "Money in and out", cols: two, rows: [line("Opening balance", c.opening, true), ...c.lines.map((l) => line(l.name, l.amount)), line("Net change", c.net, true), line("Closing balance", c.closing, true)] }]);
    }
    case "sales": {
      const s = await salesSummary(ctx, range), cust = await topCustomers(ctx, range, 20), prod = await topProducts(ctx, range, 50);
      return make([
        { heading: "Summary", cols: two, rows: [line("Net sales", s.netSales, true), line("Tax charged", s.tax), line("Average sale", s.averageSale)] },
        { heading: "Payments received, by method", cols: [{ label: "Method", width: 3 }, { label: "Payments", kind: "qty" }], rows: s.paymentsByMethod.map((x) => ({ cells: [titleCase(x.method), x.count] })) },
        { heading: "Products", cols: [{ label: "Product", width: 3 }, { label: "Sold", kind: "qty" }, { label: `Revenue (${currency})`, kind: "money", width: 1.5 }], rows: prod.map((p) => ({ cells: [p.name, p.units, p.revenue] })) },
        { heading: "Customers", cols: [{ label: "Customer", width: 3 }, { label: "Purchases", kind: "qty" }, { label: `Revenue (${currency})`, kind: "money", width: 1.5 }], rows: cust.map((c) => ({ cells: [c.name, c.orders, c.revenue] })) },
      ]);
    }
    case "receivables": case "payables": {
      const isR = kind === "receivables";
      const r = isR ? await receivables(ctx) : null, p = isR ? null : await payables(ctx);
      const d = (r ?? p)!;
      const rows = r ? r.items.map((i) => ({ who: i.customer, ...i })) : p!.items.map((i) => ({ who: i.supplier, ...i }));
      return make([
        { heading: "By age", cols: two, rows: [...d.buckets.map((b) => line(b.name, b.amount)), line("Total", d.total, true)] },
        { heading: isR ? "Unpaid invoices" : "Unpaid bills", cols: [{ label: "Number" }, { label: isR ? "Customer" : "Supplier", width: 2 }, { label: "Due", kind: "date" }, { label: "Days late", kind: "qty" }, { label: "Amount", kind: "money", width: 1.4 }], rows: rows.map((i) => ({ cells: [i.number, i.who, i.dueDate, i.daysLate || null, i.due], currency: i.currency })) },
      ]);
    }
    case "inventory": {
      requirePermission(ctx, "inventory.view", "finance.view");
      const s = await inventorySummary(ctx), a = await stockMovementAnalysis(ctx);
      return make([
        { heading: "Summary", cols: two, rows: [line("Stock value at cost", s.value, true), line("Value at selling price", s.retailValue)] },
        { heading: "Products", note: "Sold covers the last 90 days.", cols: [{ label: "Product", width: 2.6 }, { label: "In stock", kind: "qty" }, { label: "Sold", kind: "qty" }, { label: `Value (${currency})`, kind: "money", width: 1.4 }], rows: a.map((x) => ({ cells: [x.name, x.quantity, x.unitsSold, x.value] })) },
      ]);
    }
    case "comparison": {
      const c = await comparePeriods(ctx, range), prod = await topProducts(ctx, range, 200);
      return make([
        { heading: "Compared with the period before", cols: [{ label: "", width: 2 }, { label: "This period", kind: "money", width: 1.4 }, { label: "Period before", kind: "money", width: 1.4 }, { label: "Change", kind: "percent" }], rows: c.rows.map((r) => ({ cells: [r.name, r.current, r.previous, r.change] })) },
        { heading: "Profit by product", cols: [{ label: "Product", width: 2.2 }, { label: "Revenue", kind: "money", width: 1.3 }, { label: "Cost", kind: "money", width: 1.3 }, { label: "Profit", kind: "money", width: 1.3 }, { label: "Margin", kind: "percent" }], rows: [...prod].sort((a, b) => b.profit.minus(a.profit).toNumber()).map((p) => ({ cells: [p.name, p.revenue, p.cost, p.profit, p.revenue.isZero() ? null : p.profit.div(p.revenue).times(100).toDecimalPlaces(1)] })) },
      ], `${period}, compared with ${fmtDate(c.previous.from)} to ${fmtDate(c.previous.to)}`);
    }
    case "transactions": {
      const { rows, truncated } = await listTransactionsForExport(ctx, range);
      return make([{ heading: "Transactions", note: truncated ? `Only the most recent ${rows.length} are included. Choose a shorter period to see the rest.` : undefined, cols: [{ label: "Date", kind: "date" }, { label: "Description", width: 2.4 }, { label: "Category", width: 1.4 }, { label: "Account", width: 1.4 }, { label: "Amount", kind: "money", width: 1.5 }], rows: rows.map((t) => ({ cells: [t.date, t.description, t.category?.name ?? titleCase(t.kind), t.account.name, t.amount], currency: t.currency })) }]);
    }
  }
}

export function show(cell: Cell, kind: Kind | undefined, currency: string) {
  if (cell === null) return "—";
  if (kind === "money") return money(cell as Decimal, currency);
  if (kind === "qty") return qty(cell as Decimal);
  if (kind === "percent") return `${cell}%`;
  return cell instanceof Date ? fmtDate(cell) : String(cell);
}

export async function reportToPdf(ctx: Ctx, r: Report) {
  requireFeature(ctx, "export");
  return reportPdf(ctx, r.title, r.subtitle, r.sections.map((s) => ({
    heading: s.heading, note: s.note, cols: s.cols.map((c) => ({ label: c.label, width: c.width ?? 1, right: !!c.kind && c.kind !== "date" })),
    rows: s.rows.map((x) => ({ bold: x.bold, cells: x.cells.map((v, i) => show(v, s.cols[i]!.kind, x.currency ?? r.currency)) })),
  })));
}

export async function reportToXlsx(ctx: Ctx, r: Report) {
  requireFeature(ctx, "export");
  const wb = new ExcelJS.Workbook();
  wb.creator = "AI Business Manager Africa";
  for (const s of r.sections) {
    const base = s.heading.replace(/[\\/*?:[\]]/g, " ").slice(0, 28);
    let name = base;
    for (let i = 2; wb.getWorksheet(name); i++) name = `${base} ${i}`;
    const ws = wb.addWorksheet(name);
    ws.addRow([`${ctx.business.name}: ${r.title}${ctx.business.isDemo ? " (demo workspace, sample data)" : ""}`]).font = { bold: true, size: 13 };
    ws.addRow([r.subtitle]).font = { color: { argb: "FF666666" } };
    if (s.note) ws.addRow([s.note]);
    ws.addRow([]);
    // Rows can be in different currencies, so mixed tables get their own currency column.
    const mixed = s.rows.some((x) => x.currency);
    const head = ws.addRow([...s.cols.map((c) => c.label), ...(mixed ? ["Currency"] : [])]);
    head.font = { bold: true };
    head.border = { bottom: { style: "thin" } };
    for (const x of s.rows) {
      // Strings are written as text cells, never formulas, so names like "=SUM()" are harmless.
      const row = ws.addRow([...x.cells.map((v, i) => (v === null || v instanceof Date || typeof v === "string" ? v : s.cols[i]!.kind === "percent" ? Number(v) / 100 : Number(v))), ...(mixed ? [x.currency] : [])]);
      if (x.bold) row.font = { bold: true };
      s.cols.forEach((c, i) => { const f = { money: "#,##0.00;[Red]-#,##0.00", qty: "#,##0.###", percent: "0.0%", date: "d mmm yyyy", text: undefined }[c.kind ?? "text"]; if (f) row.getCell(i + 1).numFmt = f; });
    }
    s.cols.forEach((c, i) => { ws.getColumn(i + 1).width = Math.max(14, 14 * (c.width ?? 1)); if (c.kind && c.kind !== "date") head.getCell(i + 1).alignment = { horizontal: "right" }; });
    ws.views = [{ state: "frozen", ySplit: head.number }];
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
