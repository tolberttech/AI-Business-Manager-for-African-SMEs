import "server-only";
import { z } from "zod";
import type { Prisma, TxKind } from "@/generated/prisma/client";
import { addMonths, monthEnd, monthStart } from "@/lib/dates";
import { D, round2, sum, type Decimal, type Num } from "@/lib/money";
import { money } from "@/lib/format";
import { zCurrency, zDate, zId, zMoney, zMoney0, zMonth, zPercent, zText } from "@/lib/validation";
import { audit, lockRow, nextNumber, requireFeature, requirePermission, type Ctx } from "../context";
import { AppError, notFound } from "../errors";

export const DEFAULT_CATEGORIES = {
  INCOME: ["Sales", "Services", "Loan interest received", "Other income"],
  EXPENSE: ["Rent", "Utilities", "Salaries and wages", "Transport", "Supplies", "Marketing", "Airtime and internet", "Repairs", "Taxes and licences", "Bank and mobile money fees", "Loan interest", "Other expenses"],
};

// ── Exchange rates ──────────────────────────────────────────────────────────

/** Units of business currency per 1 unit of `currency`, as known on `date`. */
export async function rateFor(ctx: Ctx, currency: string, date: Date): Promise<Decimal> {
  if (currency === ctx.business.currency) return D(1);
  const r = await ctx.db.exchangeRate.findFirst({ where: { currency, date: { lte: date } }, orderBy: { date: "desc" } });
  if (!r) throw new AppError(`Add an exchange rate for ${currency} dated on or before this transaction first (Money → Exchange rates).`);
  return r.rate;
}

export async function latestRates(ctx: Ctx): Promise<Map<string, Decimal>> {
  const rows = await ctx.db.exchangeRate.findMany({ where: { date: { lte: ctx.today } }, orderBy: { date: "desc" }, distinct: ["currency"] });
  return new Map([[ctx.business.currency, D(1)], ...rows.map((r) => [r.currency, r.rate] as [string, Decimal])]);
}

export const RateInput = z.object({
  currency: zCurrency,
  rate: z.coerce.number().positive().max(1e9).describe("Units of the business currency for 1 unit of this currency"),
  date: zDate,
});
export async function setRate(ctx: Ctx, input: z.infer<typeof RateInput>) {
  requirePermission(ctx, "finance.manage");
  requireFeature(ctx, "finance_full");
  if (input.currency === ctx.business.currency) throw new AppError("The business currency always has a rate of 1.");
  const row = await ctx.db.exchangeRate.upsert({
    where: { businessId_currency_date: { businessId: ctx.businessId, currency: input.currency, date: input.date } },
    create: { businessId: ctx.businessId, ...input },
    update: { rate: input.rate },
  });
  await audit(ctx, "rate.set", "ExchangeRate", row.id, { currency: input.currency, rate: input.rate });
  return row;
}

// ── Accounts ────────────────────────────────────────────────────────────────

export async function listAccounts(ctx: Ctx, includeArchived = false) {
  requirePermission(ctx, "finance.view");
  const [accounts, sums, rates] = [
    await ctx.db.financialAccount.findMany({ where: includeArchived ? {} : { archived: false }, orderBy: { createdAt: "asc" } }),
    await ctx.db.transaction.groupBy({ by: ["accountId"], _sum: { amount: true } }),
    await latestRates(ctx),
  ];
  const bal = new Map(sums.map((s) => [s.accountId, D(s._sum.amount)]));
  return accounts.map((a) => {
    const balance = bal.get(a.id) ?? D(0);
    const rate = rates.get(a.currency);
    return { ...a, balance, baseBalance: rate ? round2(balance.times(rate)) : null };
  });
}

/** Names only, for payment forms used by people who may not see balances. */
export const accountOptions = (ctx: Ctx) =>
  ctx.db.financialAccount.findMany({ where: { archived: false }, select: { id: true, name: true, currency: true, type: true }, orderBy: { createdAt: "asc" } });

export async function accountBalance(ctx: Ctx, accountId: string) {
  const r = await ctx.db.transaction.aggregate({ where: { accountId }, _sum: { amount: true } });
  return D(r._sum.amount);
}

export const AccountInput = z.object({
  name: zText(80),
  type: z.enum(["CASH", "BANK", "MOBILE_MONEY"]),
  purpose: z.enum(["OPERATIONAL", "SAVINGS", "EMERGENCY", "OTHER"]).default("OPERATIONAL"),
  provider: zText(80).optional(),
  accountNumber: zText(60).optional(),
  currency: zCurrency,
  openingBalance: zMoney0.default(0),
});
export async function createAccount(ctx: Ctx, input: z.infer<typeof AccountInput>) {
  requirePermission(ctx, "finance.manage");
  const { openingBalance, ...data } = input;
  if (data.currency !== ctx.business.currency) {
    requireFeature(ctx, "finance_full");
    await rateFor(ctx, data.currency, ctx.today);
  }
  if (await ctx.db.financialAccount.findFirst({ where: { name: data.name } })) throw new AppError("An account with this name already exists.");
  const acc = await ctx.db.financialAccount.create({ data: { ...data, businessId: ctx.businessId } });
  if (openingBalance > 0) {
    await postTransaction(ctx, { accountId: acc.id, kind: "OPENING_BALANCE", amount: openingBalance, date: ctx.today, description: "Opening balance" });
  }
  await audit(ctx, "account.create", "FinancialAccount", acc.id, { name: acc.name, openingBalance });
  return acc;
}

export async function archiveAccount(ctx: Ctx, id: string) {
  requirePermission(ctx, "finance.manage", "records.delete");
  const acc = await ctx.db.financialAccount.findUnique({ where: { id } });
  if (!acc) throw notFound("Account");
  if (!(await accountBalance(ctx, id)).isZero()) throw new AppError("Move the remaining balance out before closing this account.");
  await ctx.db.financialAccount.update({ where: { id }, data: { archived: true } });
  await audit(ctx, "account.archive", "FinancialAccount", id, { name: acc.name });
}

// ── Ledger ──────────────────────────────────────────────────────────────────

interface Posting {
  accountId: string;
  kind: TxKind;
  /** Signed, in the account's currency. */
  amount: Num;
  date: Date;
  description: string;
  categoryId?: string;
  reference?: string;
  receiptFileId?: string;
  loanId?: string;
  transferId?: string;
  payrollRunId?: string;
}

/** The only function that writes to the cash ledger. */
export async function postTransaction(ctx: Ctx, p: Posting) {
  if (p.date > ctx.today) throw new AppError("The date cannot be in the future.");
  await lockRow(ctx, "FinancialAccount", p.accountId);
  const acc = await ctx.db.financialAccount.findUnique({ where: { id: p.accountId } });
  if (!acc || acc.archived) throw notFound("Account");
  const amount = round2(p.amount);
  if (amount.isZero()) throw new AppError("The amount cannot be zero.");
  if (amount.isNegative() && acc.type !== "BANK") {
    const bal = await accountBalance(ctx, acc.id);
    if (bal.plus(amount).isNegative()) throw new AppError(`${acc.name} only has ${money(bal, acc.currency)}. Choose another account or record the missing money coming in first.`);
  }
  const rate = await rateFor(ctx, acc.currency, p.date);
  return ctx.db.transaction.create({
    data: { ...p, businessId: ctx.businessId, amount, currency: acc.currency, exchangeRate: rate, baseAmount: round2(amount.times(rate)), createdById: ctx.userId },
  });
}

export const TransactionInput = z.object({
  kind: z.enum(["INCOME", "EXPENSE"]),
  accountId: zId,
  amount: zMoney.describe("Positive amount in the account's currency"),
  date: zDate,
  categoryId: zId,
  description: zText(300),
  reference: zText(100).optional(),
  receiptFileId: zId.optional(),
});
export async function recordTransaction(ctx: Ctx, input: z.infer<typeof TransactionInput>) {
  requirePermission(ctx, "finance.manage");
  const cat = await ctx.db.category.findUnique({ where: { id: input.categoryId } });
  if (!cat || cat.type !== input.kind) throw new AppError(`Choose an ${input.kind.toLowerCase()} category.`);
  if (input.receiptFileId && !(await ctx.db.fileObject.findUnique({ where: { id: input.receiptFileId } }))) throw notFound("Receipt file");
  const t = await postTransaction(ctx, { ...input, amount: input.kind === "EXPENSE" ? -input.amount : input.amount });
  await audit(ctx, `${input.kind.toLowerCase()}.create`, "Transaction", t.id, { amount: input.amount, currency: t.currency, category: cat.name, description: input.description });
  return t;
}

export async function deleteTransaction(ctx: Ctx, id: string) {
  requirePermission(ctx, "finance.manage", "records.delete");
  const t = await ctx.db.transaction.findUnique({ where: { id }, include: { account: true } });
  if (!t) throw notFound("Transaction");
  if (!["INCOME", "EXPENSE", "OPENING_BALANCE"].includes(t.kind) || t.loanId) {
    throw new AppError("This entry was created by an invoice, bill, transfer, loan or payroll. Reverse it there instead.");
  }
  if (t.amount.isPositive() && t.account.type !== "BANK") {
    await lockRow(ctx, "FinancialAccount", t.accountId);
    if ((await accountBalance(ctx, t.accountId)).minus(t.amount).isNegative()) throw new AppError(`Deleting this would leave ${t.account.name} with a negative balance.`);
  }
  await ctx.db.transaction.delete({ where: { id } });
  await audit(ctx, "transaction.delete", "Transaction", id, { kind: t.kind, amount: t.amount.toString(), currency: t.currency, description: t.description, date: t.date.toISOString().slice(0, 10) });
}

export interface TxFilter { q?: string; kind?: string; accountId?: string; from?: Date; to?: Date; page?: number; take?: number }
export async function listTransactions(ctx: Ctx, f: TxFilter = {}) {
  requirePermission(ctx, "finance.view");
  const take = f.take ?? 30;
  const where: Prisma.TransactionWhereInput = {
    ...(f.kind ? { kind: f.kind as TxKind } : {}),
    ...(f.accountId ? { accountId: f.accountId } : {}),
    ...(f.from || f.to ? { date: { gte: f.from, lte: f.to } } : {}),
    ...(f.q ? { OR: [{ description: { contains: f.q, mode: "insensitive" } }, { reference: { contains: f.q, mode: "insensitive" } }] } : {}),
  };
  const total = await ctx.db.transaction.count({ where });
  const rows = await ctx.db.transaction.findMany({
    where, include: { account: { select: { name: true } }, category: { select: { name: true } } },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }], take, skip: ((f.page ?? 1) - 1) * take,
  });
  return { rows, total, pages: Math.max(1, Math.ceil(total / take)) };
}

export const CategoryInput = z.object({ name: zText(60), type: z.enum(["INCOME", "EXPENSE"]) });
export async function createCategory(ctx: Ctx, input: z.infer<typeof CategoryInput>) {
  requirePermission(ctx, "finance.manage");
  if (await ctx.db.category.findFirst({ where: input })) throw new AppError("This category already exists.");
  const c = await ctx.db.category.create({ data: { ...input, businessId: ctx.businessId } });
  await audit(ctx, "category.create", "Category", c.id, input);
  return c;
}

export async function categoryByName(ctx: Ctx, type: "INCOME" | "EXPENSE", name: string) {
  return ctx.db.category.upsert({
    where: { businessId_type_name: { businessId: ctx.businessId, type, name } },
    create: { businessId: ctx.businessId, type, name }, update: {},
  });
}

// ── Transfers ───────────────────────────────────────────────────────────────

export const TransferInput = z.object({
  fromAccountId: zId, toAccountId: zId,
  fromAmount: zMoney.describe("Amount leaving, in the source account's currency"),
  toAmount: zMoney.optional().describe("Amount arriving, required when the currencies differ"),
  date: zDate, note: zText(200).optional(),
});
export async function createTransfer(ctx: Ctx, input: z.infer<typeof TransferInput>) {
  requirePermission(ctx, "finance.manage");
  if (input.fromAccountId === input.toAccountId) throw new AppError("Choose two different accounts.");
  const accs = await ctx.db.financialAccount.findMany({ where: { id: { in: [input.fromAccountId, input.toAccountId] } } });
  const from = accs.find((a) => a.id === input.fromAccountId);
  const to = accs.find((a) => a.id === input.toAccountId);
  if (!from || !to) throw notFound("Account");
  if (from.currency !== to.currency && !input.toAmount) throw new AppError(`Enter the ${to.currency} amount received.`);
  const toAmount = from.currency === to.currency ? input.fromAmount : input.toAmount!;
  const tr = await ctx.db.transfer.create({
    data: { businessId: ctx.businessId, fromAccountId: from.id, toAccountId: to.id, fromAmount: input.fromAmount, toAmount, rate: D(toAmount).div(input.fromAmount).toDecimalPlaces(8), date: input.date, note: input.note, createdById: ctx.userId },
  });
  await postTransaction(ctx, { accountId: from.id, kind: "TRANSFER_OUT", amount: -input.fromAmount, date: input.date, description: `Transfer to ${to.name}`, transferId: tr.id });
  await postTransaction(ctx, { accountId: to.id, kind: "TRANSFER_IN", amount: toAmount, date: input.date, description: `Transfer from ${from.name}`, transferId: tr.id });
  await audit(ctx, "transfer.create", "Transfer", tr.id, { from: from.name, to: to.name, fromAmount: input.fromAmount, toAmount });
  return tr;
}

// ── Budgets ─────────────────────────────────────────────────────────────────

export const BudgetInput = z.object({ categoryId: zId, month: zMonth, amount: zMoney });
export async function setBudget(ctx: Ctx, input: z.infer<typeof BudgetInput>) {
  requirePermission(ctx, "finance.manage");
  requireFeature(ctx, "finance_full");
  const cat = await ctx.db.category.findUnique({ where: { id: input.categoryId } });
  if (!cat || cat.type !== "EXPENSE") throw new AppError("Budgets are set on expense categories.");
  const b = await ctx.db.budget.upsert({
    where: { businessId_categoryId_month: { businessId: ctx.businessId, categoryId: input.categoryId, month: input.month } },
    create: { businessId: ctx.businessId, ...input }, update: { amount: input.amount },
  });
  await audit(ctx, "budget.set", "Budget", b.id, { category: cat.name, amount: input.amount, month: input.month.toISOString().slice(0, 7) });
  return b;
}

export async function budgetStatus(ctx: Ctx, month = monthStart(ctx.today)) {
  requirePermission(ctx, "finance.view");
  const budgets = await ctx.db.budget.findMany({ where: { month }, include: { category: true }, orderBy: { category: { name: "asc" } } });
  const range = { gte: month, lte: monthEnd(month) };
  const spent = await ctx.db.transaction.groupBy({ by: ["categoryId"], where: { kind: { in: ["EXPENSE", "PAYROLL"] }, date: range }, _sum: { baseAmount: true } });
  const bills = await ctx.db.bill.findMany({ where: { isInventory: false, voidedAt: null, billDate: range }, select: { categoryId: true, total: true, exchangeRate: true } });
  return budgets.map((b) => {
    const s = D(spent.find((x) => x.categoryId === b.categoryId)?._sum.baseAmount).neg()
      .plus(sum(bills.filter((x) => x.categoryId === b.categoryId).map((x) => round2(x.total.times(x.exchangeRate)))));
    return { id: b.id, category: b.category.name, categoryId: b.categoryId, budget: b.amount, spent: s, remaining: b.amount.minus(s), usedPct: s.div(b.amount).times(100).toDecimalPlaces(0).toNumber() };
  });
}

// ── Loans and debts ─────────────────────────────────────────────────────────

export const LoanInput = z.object({
  direction: z.enum(["BORROWED", "LENT"]), counterparty: zText(120), principal: zMoney, accountId: zId,
  interestRate: zPercent.default(0), startDate: zDate, dueDate: zDate.optional(), notes: zText(500).optional(),
});
export async function createLoan(ctx: Ctx, input: z.infer<typeof LoanInput>) {
  requirePermission(ctx, "finance.manage");
  requireFeature(ctx, "finance_full");
  const { accountId, ...data } = input;
  const acc = await ctx.db.financialAccount.findUnique({ where: { id: accountId } });
  if (!acc) throw notFound("Account");
  const loan = await ctx.db.loan.create({ data: { ...data, businessId: ctx.businessId, currency: acc.currency, outstanding: data.principal } });
  const borrowed = data.direction === "BORROWED";
  await postTransaction(ctx, { accountId, kind: borrowed ? "LOAN_IN" : "LOAN_OUT", amount: borrowed ? data.principal : -data.principal, date: data.startDate, description: borrowed ? `Loan from ${data.counterparty}` : `Loan to ${data.counterparty}`, loanId: loan.id });
  await audit(ctx, "loan.create", "Loan", loan.id, { direction: data.direction, counterparty: data.counterparty, principal: data.principal });
  return loan;
}

export const LoanPaymentInput = z.object({ loanId: zId, accountId: zId, principal: zMoney0, interest: zMoney0.default(0), date: zDate });
export async function recordLoanPayment(ctx: Ctx, input: z.infer<typeof LoanPaymentInput>) {
  requirePermission(ctx, "finance.manage");
  requireFeature(ctx, "finance_full");
  if (input.principal + input.interest <= 0) throw new AppError("Enter a principal or interest amount.");
  await lockRow(ctx, "Loan", input.loanId);
  const loan = await ctx.db.loan.findUnique({ where: { id: input.loanId } });
  if (!loan) throw notFound("Loan");
  const acc = await ctx.db.financialAccount.findUnique({ where: { id: input.accountId } });
  if (!acc) throw notFound("Account");
  if (acc.currency !== loan.currency) throw new AppError(`Use a ${loan.currency} account for this loan.`);
  if (loan.outstanding.lt(input.principal)) throw new AppError(`Only ${money(loan.outstanding, loan.currency)} is still outstanding.`);
  const borrowed = loan.direction === "BORROWED";
  const sign = borrowed ? -1 : 1;
  if (input.principal > 0) {
    await postTransaction(ctx, { accountId: acc.id, kind: borrowed ? "LOAN_OUT" : "LOAN_IN", amount: sign * input.principal, date: input.date, loanId: loan.id, description: borrowed ? `Repayment to ${loan.counterparty}` : `Repayment from ${loan.counterparty}` });
  }
  if (input.interest > 0) {
    const cat = await categoryByName(ctx, borrowed ? "EXPENSE" : "INCOME", borrowed ? "Loan interest" : "Loan interest received");
    await postTransaction(ctx, { accountId: acc.id, kind: borrowed ? "EXPENSE" : "INCOME", amount: sign * input.interest, date: input.date, loanId: loan.id, categoryId: cat.id, description: `Loan interest: ${loan.counterparty}` });
  }
  const updated = await ctx.db.loan.update({ where: { id: loan.id }, data: { outstanding: { decrement: input.principal } } });
  await audit(ctx, "loan.payment", "Loan", loan.id, { principal: input.principal, interest: input.interest });
  return updated;
}

// ── Bills (accounts payable) ────────────────────────────────────────────────

export const BillInput = z.object({
  supplierId: zId.optional(), categoryId: zId, description: zText(300), billDate: zDate, dueDate: zDate.optional(),
  currency: zCurrency.optional(), total: zMoney,
});
export async function createBill(ctx: Ctx, input: z.infer<typeof BillInput>) {
  requirePermission(ctx, "finance.manage");
  requireFeature(ctx, "finance_full");
  const cat = await ctx.db.category.findUnique({ where: { id: input.categoryId } });
  if (!cat || cat.type !== "EXPENSE") throw new AppError("Choose an expense category.");
  if (input.supplierId && !(await ctx.db.supplier.findUnique({ where: { id: input.supplierId } }))) throw notFound("Supplier");
  if (input.dueDate && input.dueDate < input.billDate) throw new AppError("The due date cannot be before the bill date.");
  const currency = input.currency ?? ctx.business.currency;
  const bill = await ctx.db.bill.create({ data: { ...input, businessId: ctx.businessId, number: await nextNumber(ctx, "BIL"), currency, exchangeRate: await rateFor(ctx, currency, input.billDate) } });
  await audit(ctx, "bill.create", "Bill", bill.id, { number: bill.number, total: input.total, currency });
  return bill;
}

/** Converts an amount of `currency` into the paying account's currency through the business currency. */
async function toAccountCurrency(ctx: Ctx, amount: Num, currency: string, accountCurrency: string, date: Date) {
  if (currency === accountCurrency) return round2(amount);
  return round2(D(amount).times(await rateFor(ctx, currency, date)).div(await rateFor(ctx, accountCurrency, date)));
}

/**
 * Settles part of an invoice (in) or bill (out). Returns the ledger entry and the realised
 * exchange difference against the rate the document was booked at.
 */
export async function settle(ctx: Ctx, o: { direction: "in" | "out"; kind: TxKind; accountId: string; amount: Num; currency: string; bookedRate: Num; date: Date; description: string; reference?: string }) {
  const acc = await ctx.db.financialAccount.findUnique({ where: { id: o.accountId } });
  if (!acc) throw notFound("Account");
  const value = await toAccountCurrency(ctx, o.amount, o.currency, acc.currency, o.date);
  const t = await postTransaction(ctx, { accountId: acc.id, kind: o.kind, amount: o.direction === "in" ? value : value.neg(), date: o.date, description: o.description, reference: o.reference });
  const booked = round2(D(o.amount).times(o.bookedRate));
  const fx = o.direction === "in" ? t.baseAmount.minus(booked) : booked.minus(t.baseAmount.abs());
  return { transaction: t, fxDifference: o.currency === ctx.business.currency && acc.currency === ctx.business.currency ? D(0) : round2(fx) };
}

export const BillPaymentInput = z.object({ billId: zId, accountId: zId, amount: zMoney.describe("In the bill's currency"), date: zDate });
export async function payBill(ctx: Ctx, input: z.infer<typeof BillPaymentInput>) {
  requirePermission(ctx, "finance.manage");
  await lockRow(ctx, "Bill", input.billId);
  const bill = await ctx.db.bill.findUnique({ where: { id: input.billId } });
  if (!bill || bill.voidedAt) throw notFound("Bill");
  const due = bill.total.minus(bill.amountPaid);
  if (due.lt(input.amount)) throw new AppError(`Only ${money(due, bill.currency)} is due on ${bill.number}.`);
  const s = await settle(ctx, { direction: "out", kind: "BILL_PAYMENT", accountId: input.accountId, amount: input.amount, currency: bill.currency, bookedRate: bill.exchangeRate, date: input.date, description: `Payment for ${bill.number}: ${bill.description}` });
  const p = await ctx.db.billPayment.create({ data: { businessId: ctx.businessId, billId: bill.id, accountId: input.accountId, transactionId: s.transaction.id, amount: input.amount, fxDifference: s.fxDifference, date: input.date } });
  await ctx.db.bill.update({ where: { id: bill.id }, data: { amountPaid: { increment: input.amount } } });
  await audit(ctx, "bill.pay", "Bill", bill.id, { number: bill.number, amount: input.amount, currency: bill.currency });
  return p;
}

export async function voidBill(ctx: Ctx, id: string) {
  requirePermission(ctx, "finance.manage", "records.delete");
  await lockRow(ctx, "Bill", id);
  const bill = await ctx.db.bill.findUnique({ where: { id } });
  if (!bill || bill.voidedAt) throw notFound("Bill");
  if (bill.isInventory) throw new AppError("This bill records stock you received, so it cannot be voided. Adjust the stock instead.");
  if (!bill.amountPaid.isZero()) throw new AppError("A bill with payments cannot be voided.");
  await ctx.db.bill.update({ where: { id }, data: { voidedAt: new Date() } });
  await audit(ctx, "bill.void", "Bill", id, { number: bill.number });
}

export const nextMonths = (from: Date, n: number) => Array.from({ length: n }, (_, i) => addMonths(monthStart(from), i));

const EXPORT_MAX = 5000;
export async function listTransactionsForExport(ctx: Ctx, { from, to }: { from: Date; to: Date }) {
  requirePermission(ctx, "finance.view");
  const rows = await ctx.db.transaction.findMany({ where: { date: { gte: from, lte: to } }, include: { account: { select: { name: true } }, category: { select: { name: true } } }, orderBy: [{ date: "desc" }, { createdAt: "desc" }], take: EXPORT_MAX + 1 });
  return { rows: rows.slice(0, EXPORT_MAX), truncated: rows.length > EXPORT_MAX };
}
