import "server-only";
import { z } from "zod";
import type { Invoice, InvoiceItem, Prisma } from "@/generated/prisma/client";
import { monthStart } from "@/lib/dates";
import { computeTotals, D, round2, sum } from "@/lib/money";
import { money } from "@/lib/format";
import { PLANS } from "@/lib/permissions";
import { zBool, zCurrency, zDate, zId, zMoney, zMoney0, zPercent, zQty, zText } from "@/lib/validation";
import { audit, lockRow, nextNumber, requireFeature, requirePermission, type Ctx } from "../context";
import { AppError, notFound } from "../errors";
import { rateFor, settle } from "./finance";
import { moveStock } from "./inventory";

/** Documents that count as sales: issued invoices and direct sales. */
export const ISSUED = { type: { in: ["INVOICE", "SALE"] }, status: { in: ["SENT", "PARTIAL", "PAID"] } } satisfies Prisma.InvoiceWhereInput;
export const OPEN = { type: { in: ["INVOICE", "SALE"] }, status: { in: ["SENT", "PARTIAL"] } } satisfies Prisma.InvoiceWhereInput;

export const isOverdue = (i: Pick<Invoice, "type" | "status" | "dueDate">, today: Date) =>
  i.type !== "QUOTATION" && (i.status === "SENT" || i.status === "PARTIAL") && !!i.dueDate && i.dueDate < today;

const PaymentFields = { accountId: zId, method: z.enum(["CASH", "BANK_TRANSFER", "MOBILE_MONEY", "OTHER"]), reference: zText(100).optional() };

export const InvoiceInput = z.object({
  type: z.enum(["QUOTATION", "INVOICE", "SALE"]),
  customerId: zId.optional(),
  issueDate: zDate,
  dueDate: zDate.optional(),
  currency: zCurrency.optional(),
  items: z.array(z.object({ productId: zId.optional(), description: zText(300), quantity: zQty, unitPrice: zMoney0 })).min(1, "Add at least one item").max(100),
  discount: zMoney0.default(0),
  taxRate: zPercent.optional().describe("Percent. Defaults to the business tax rate"),
  notes: zText(1000).optional(),
  draft: zBool.default(false),
  /** Direct sales are paid in full immediately. */
  payment: z.object(PaymentFields).optional(),
});
export type InvoiceInput = z.infer<typeof InvoiceInput>;

async function assertDocLimit(ctx: Ctx) {
  const limit = PLANS[ctx.plan].limits.salesDocs;
  if (limit === null) return;
  await lockRow(ctx, "Business", ctx.businessId); // serialises concurrent creation at the limit
  const n = await ctx.db.invoice.count({ where: { createdAt: { gte: monthStart(new Date()) } } });
  if (n >= limit) throw new AppError(`Your ${PLANS[ctx.plan].name} plan includes ${limit} sales documents a month. Upgrade for unlimited invoices.`, 402, "plan_limit");
}

async function prepare(ctx: Ctx, input: InvoiceInput) {
  if (input.dueDate && input.dueDate < input.issueDate) throw new AppError("The due date cannot be before the issue date.");
  if (input.type !== "QUOTATION" && input.issueDate > ctx.today) throw new AppError("The issue date cannot be in the future.");
  if (input.type === "INVOICE" && !input.customerId) throw new AppError("Choose a customer for this invoice.");
  if (input.customerId && !(await ctx.db.customer.findUnique({ where: { id: input.customerId } }))) throw notFound("Customer");
  const productIds = [...new Set(input.items.flatMap((i) => i.productId ?? []))];
  if ((await ctx.db.product.count({ where: { id: { in: productIds }, archived: false } })) !== productIds.length) throw notFound("Product");
  const currency = input.currency ?? ctx.business.currency;
  if (currency !== ctx.business.currency) requireFeature(ctx, "finance_full");
  const taxRate = input.taxRate ?? ctx.business.taxRate;
  const t = computeTotals(input.items, input.discount, taxRate);
  if (t.net.isNegative()) throw new AppError("The discount is larger than the subtotal.");
  const items = input.items.map((i, position) => ({ ...i, position, businessId: ctx.businessId, lineTotal: t.lineTotals[position]! }));
  const data = {
    customerId: input.customerId ?? null, issueDate: input.issueDate, dueDate: input.dueDate ?? null, currency, exchangeRate: await rateFor(ctx, currency, input.issueDate),
    subtotal: t.subtotal, discount: t.discount, taxRate, taxAmount: t.taxAmount, total: t.total, notes: input.notes ?? null,
  };
  return { data, items };
}

export async function createInvoice(ctx: Ctx, input: InvoiceInput, convertedFromId?: string) {
  requirePermission(ctx, "sales.manage");
  await assertDocLimit(ctx);
  if (input.type === "SALE" && !input.payment) throw new AppError("Choose how the customer paid.");
  const { data, items } = await prepare(ctx, input);
  const prefix = input.type === "QUOTATION" ? "QUO" : input.type === "SALE" ? "SAL" : "INV";
  const inv = await ctx.db.invoice.create({
    data: { ...data, businessId: ctx.businessId, type: input.type, number: await nextNumber(ctx, prefix), status: input.type === "QUOTATION" && !input.draft ? "SENT" : "DRAFT", createdById: ctx.userId, convertedFromId },
  });
  await ctx.db.invoiceItem.createMany({ data: items.map((i) => ({ ...i, invoiceId: inv.id })) });
  await audit(ctx, `${input.type.toLowerCase()}.create`, "Invoice", inv.id, { number: inv.number, total: inv.total.toString(), currency: inv.currency });
  if (input.type !== "QUOTATION" && (!input.draft || input.type === "SALE")) await issue(ctx, inv.id);
  if (input.type === "SALE" && inv.total.gt(0)) await recordPayment(ctx, { invoiceId: inv.id, amount: inv.total.toNumber(), date: input.issueDate, ...input.payment! });
  return ctx.db.invoice.findUniqueOrThrow({ where: { id: inv.id } });
}

export async function updateDraft(ctx: Ctx, id: string, input: InvoiceInput) {
  requirePermission(ctx, "sales.manage");
  await lockRow(ctx, "Invoice", id);
  const inv = await ctx.db.invoice.findUnique({ where: { id } });
  if (!inv) throw notFound("Invoice");
  if (!(inv.status === "DRAFT" || (inv.type === "QUOTATION" && inv.status === "SENT"))) throw new AppError("Issued invoices cannot be edited. Void it and create a new one.");
  const { data, items } = await prepare(ctx, { ...input, type: inv.type });
  await ctx.db.invoiceItem.deleteMany({ where: { invoiceId: id } });
  await ctx.db.invoiceItem.createMany({ data: items.map((i) => ({ ...i, invoiceId: id })) });
  const u = await ctx.db.invoice.update({ where: { id }, data });
  await audit(ctx, "invoice.update", "Invoice", id, { number: inv.number, oldTotal: inv.total.toString(), newTotal: u.total.toString() });
  if (inv.type === "INVOICE" && !input.draft) await issue(ctx, id);
  return u;
}

/** Makes a draft official: checks credit, takes stock out and captures its cost. */
export async function issue(ctx: Ctx, id: string) {
  requirePermission(ctx, "sales.manage");
  await lockRow(ctx, "Invoice", id);
  const inv = await ctx.db.invoice.findUnique({ where: { id }, include: { items: { orderBy: { productId: "asc" } }, customer: true } });
  if (!inv) throw notFound("Invoice");
  if (inv.status !== "DRAFT") throw new AppError("This document has already been issued.");
  if (inv.type === "INVOICE" && inv.customer?.creditLimit) {
    const owed = await customerBalance(ctx, inv.customer.id);
    if (owed.plus(inv.total.times(inv.exchangeRate)).gt(inv.customer.creditLimit)) {
      throw new AppError(`${inv.customer.name} would owe more than their credit limit of ${money(inv.customer.creditLimit, ctx.business.currency)}. They already owe ${money(owed, ctx.business.currency)}.`);
    }
  }
  if (inv.type !== "QUOTATION") await takeStock(ctx, inv, inv.items);
  const u = await ctx.db.invoice.update({ where: { id }, data: { status: inv.total.isZero() && inv.type !== "QUOTATION" ? "PAID" : "SENT" } });
  await audit(ctx, "invoice.issue", "Invoice", id, { number: inv.number });
  return u;
}

async function takeStock(ctx: Ctx, inv: Invoice, items: InvoiceItem[]) {
  for (const i of items) {
    if (!i.productId) continue;
    const p = await moveStock(ctx, { productId: i.productId, type: "SOLD", quantity: i.quantity.neg(), date: inv.issueDate, reference: inv.number });
    await ctx.db.invoiceItem.update({ where: { id: i.id }, data: { unitCost: p.costPrice } });
  }
}

export async function convertQuotation(ctx: Ctx, id: string) {
  requirePermission(ctx, "sales.manage");
  await lockRow(ctx, "Invoice", id);
  const q = await ctx.db.invoice.findUnique({ where: { id }, include: { items: { orderBy: { position: "asc" } } } });
  if (!q || q.type !== "QUOTATION") throw notFound("Quotation");
  if (q.status !== "SENT" && q.status !== "DRAFT") throw new AppError("This quotation was already converted or voided.");
  if (!q.customerId) throw new AppError("Add a customer to the quotation first.");
  const inv = await createInvoice(ctx, {
    type: "INVOICE", customerId: q.customerId, issueDate: ctx.today, currency: q.currency, discount: q.discount.toNumber(), taxRate: q.taxRate.toNumber(), notes: q.notes ?? undefined, draft: true,
    items: q.items.map((i) => ({ productId: i.productId ?? undefined, description: i.description, quantity: i.quantity.toNumber(), unitPrice: i.unitPrice.toNumber() })),
  }, q.id);
  await ctx.db.invoice.update({ where: { id }, data: { status: "ACCEPTED" } });
  await audit(ctx, "quotation.convert", "Invoice", id, { number: q.number, invoice: inv.number });
  return inv;
}

export const PaymentInput = z.object({ invoiceId: zId, amount: zMoney.describe("In the invoice's currency"), date: zDate, ...PaymentFields });
export async function recordPayment(ctx: Ctx, input: z.infer<typeof PaymentInput>) {
  requirePermission(ctx, "sales.manage");
  await lockRow(ctx, "Invoice", input.invoiceId);
  const inv = await ctx.db.invoice.findUnique({ where: { id: input.invoiceId }, include: { customer: { select: { name: true } } } });
  if (!inv || inv.type === "QUOTATION") throw notFound("Invoice");
  if (inv.status !== "SENT" && inv.status !== "PARTIAL") throw new AppError(inv.status === "PAID" ? "This invoice is already fully paid." : `Payments cannot be recorded on a ${inv.status.toLowerCase()} invoice.`);
  const due = inv.total.minus(inv.amountPaid);
  if (due.lt(input.amount)) throw new AppError(`Only ${money(due, inv.currency)} is due on ${inv.number}.`);
  if (input.date < inv.issueDate) throw new AppError("The payment date cannot be before the invoice date.");
  const s = await settle(ctx, { direction: "in", kind: "INVOICE_PAYMENT", accountId: input.accountId, amount: input.amount, currency: inv.currency, bookedRate: inv.exchangeRate, date: input.date, reference: input.reference, description: `Payment for ${inv.number}${inv.customer ? ` from ${inv.customer.name}` : ""}` });
  const p = await ctx.db.payment.create({
    data: { businessId: ctx.businessId, receiptNumber: await nextNumber(ctx, "REC"), invoiceId: inv.id, accountId: input.accountId, transactionId: s.transaction.id, amount: input.amount, fxDifference: s.fxDifference, method: input.method, reference: input.reference, date: input.date, createdById: ctx.userId },
  });
  await ctx.db.invoice.update({ where: { id: inv.id }, data: { amountPaid: { increment: input.amount }, status: due.eq(input.amount) ? "PAID" : "PARTIAL" } });
  await audit(ctx, "payment.record", "Payment", p.id, { invoice: inv.number, receipt: p.receiptNumber, amount: input.amount, currency: inv.currency, method: input.method });
  return p;
}

export async function reversePayment(ctx: Ctx, id: string) {
  requirePermission(ctx, "sales.manage", "records.delete");
  const found = await ctx.db.payment.findUnique({ where: { id } });
  if (!found) throw notFound("Payment");
  await lockRow(ctx, "Invoice", found.invoiceId);
  const p = await ctx.db.payment.findUnique({ where: { id }, include: { invoice: true, account: true, transaction: true } });
  if (!p) throw notFound("Payment");
  await lockRow(ctx, "FinancialAccount", p.accountId);
  const bal = await ctx.db.transaction.aggregate({ where: { accountId: p.accountId }, _sum: { amount: true } });
  if (p.account.type !== "BANK" && D(bal._sum.amount).minus(p.transaction.amount).isNegative()) throw new AppError(`Reversing this would leave ${p.account.name} with a negative balance.`);
  await ctx.db.payment.delete({ where: { id } });
  await ctx.db.transaction.delete({ where: { id: p.transactionId } });
  const paid = p.invoice.amountPaid.minus(p.amount);
  await ctx.db.invoice.update({ where: { id: p.invoiceId }, data: { amountPaid: paid, status: paid.isZero() ? "SENT" : "PARTIAL" } });
  await audit(ctx, "payment.reverse", "Payment", id, { invoice: p.invoice.number, receipt: p.receiptNumber, amount: p.amount.toString() });
}

/** Voids a document and returns its goods to stock. Numbers are never reused. */
export async function voidInvoice(ctx: Ctx, id: string) {
  requirePermission(ctx, "sales.manage", "records.delete");
  await lockRow(ctx, "Invoice", id);
  const inv = await ctx.db.invoice.findUnique({ where: { id }, include: { items: { orderBy: { productId: "asc" } } } });
  if (!inv) throw notFound("Invoice");
  if (inv.status === "VOID") throw new AppError("This document is already void.");
  if (!inv.amountPaid.isZero()) throw new AppError("Reverse the payments on this document before voiding it.");
  if (inv.type !== "QUOTATION" && inv.status !== "DRAFT") {
    for (const i of inv.items) if (i.productId) await moveStock(ctx, { productId: i.productId, type: "RETURNED", quantity: i.quantity, unitCost: i.unitCost, date: ctx.today, reference: inv.number, note: "Document voided" });
  }
  await ctx.db.invoice.update({ where: { id }, data: { status: "VOID" } });
  await audit(ctx, "invoice.void", "Invoice", id, { number: inv.number, total: inv.total.toString() });
}

/** What a customer owes, in the business currency. */
export async function customerBalance(ctx: Ctx, customerId: string) {
  const open = await ctx.db.invoice.findMany({ where: { customerId, ...OPEN }, select: { total: true, amountPaid: true, exchangeRate: true } });
  return sum(open.map((i) => round2(i.total.minus(i.amountPaid).times(i.exchangeRate))));
}

export async function listInvoices(ctx: Ctx, f: { type?: "QUOTATION" | "INVOICE" | "SALE"; status?: string; q?: string; customerId?: string; page?: number; take?: number } = {}) {
  requirePermission(ctx, "sales.view");
  const take = f.take ?? 30;
  const where: Prisma.InvoiceWhereInput = {
    ...(f.type ? { type: f.type } : {}), ...(f.customerId ? { customerId: f.customerId } : {}),
    ...(f.status === "OVERDUE" ? { ...OPEN, dueDate: { lt: ctx.today } } : f.status === "OPEN" ? OPEN : f.status ? { status: f.status as Invoice["status"] } : {}),
    ...(f.type ? { type: f.type } : {}),
    ...(f.q ? { OR: [{ number: { contains: f.q, mode: "insensitive" } }, { customer: { name: { contains: f.q, mode: "insensitive" } } }] } : {}),
  };
  const total = await ctx.db.invoice.count({ where });
  const rows = await ctx.db.invoice.findMany({ where, include: { customer: { select: { id: true, name: true } } }, orderBy: [{ issueDate: "desc" }, { createdAt: "desc" }], take, skip: ((f.page ?? 1) - 1) * take });
  return { rows, total, pages: Math.max(1, Math.ceil(total / take)) };
}

export async function getInvoice(ctx: Ctx, id: string) {
  requirePermission(ctx, "sales.view");
  const inv = await ctx.db.invoice.findUnique({ where: { id }, include: { customer: true, items: { orderBy: { position: "asc" } }, payments: { orderBy: { date: "asc" }, include: { account: { select: { name: true } } } } } });
  if (!inv) throw notFound("Document");
  return inv;
}
