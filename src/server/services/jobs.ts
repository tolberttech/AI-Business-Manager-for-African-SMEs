import "server-only";
import { addDays, daysBetween, monthStart } from "@/lib/dates";
import { fmtDate, money } from "@/lib/format";
import { hasFeature, PLANS, type Permission } from "@/lib/permissions";
import { runBillingMaintenance } from "../billing/service";
import { audit, requirePermission, withTenant, type Ctx } from "../context";
import { systemDb } from "../db";
import { sendEmail } from "../email";
import { emailConfigured } from "../env";
import { AppError } from "../errors";
import { log, reportError } from "../log";
import { inventorySummary } from "./inventory";
import { invoicePdf } from "./pdf";
import { payables, profitAndLoss, receivables } from "./reports";
import { getInvoice, OPEN } from "./sales";

interface Note { key: string; title: string; body: string; link: string; permission: Permission }

/** Repeated runs don't duplicate notifications because each has a stable key. */
export async function refreshNotifications(ctx: Ctx) {
  const notes: Note[] = [];
  const week = Math.floor(ctx.today.getTime() / (7 * 86_400_000));
  const m = (n: { toString(): string }) => money(n, ctx.business.currency);
  for (const i of (await receivables(ctx)).items.filter((i) => i.daysLate > 0)) notes.push({ key: `overdue:${i.id}:${week}`, title: `${i.number} is overdue`, body: `${i.customer} owes ${money(i.due, i.currency)}, ${i.daysLate} days late.`, link: `sales/${i.id}`, permission: "sales.view" });
  for (const b of (await payables(ctx)).items.filter((b) => b.dueDate && daysBetween(ctx.today, b.dueDate) <= 3)) notes.push({ key: `bill:${b.id}:${week}`, title: `Bill ${b.number} ${b.daysLate ? "is overdue" : "is due soon"}`, body: `${money(b.due, b.currency)} to ${b.supplier}, due ${fmtDate(b.dueDate)}.`, link: "money/bills", permission: "finance.view" });
  if (hasFeature(ctx.plan, "inventory")) for (const p of (await inventorySummary(ctx)).lowStock) notes.push({ key: `low:${p.id}:${week}`, title: `${p.name} is running low`, body: `${p.quantity} ${p.unit} left. Reorder level is ${p.reorderLevel}.`, link: `inventory/${p.id}`, permission: "inventory.view" });
  for (const f of await ctx.db.followUp.findMany({ where: { doneAt: null, dueDate: { lte: ctx.today } }, include: { customer: true } })) notes.push({ key: `follow:${f.id}`, title: `Follow up with ${f.customer.name}`, body: f.note, link: `customers/${f.customerId}`, permission: "contacts.view" });
  for (const t of await ctx.db.task.findMany({ where: { status: { not: "DONE" }, dueDate: { lt: ctx.today } } })) notes.push({ key: `task:${t.id}`, title: "Task overdue", body: t.title, link: "tasks", permission: "tasks.manage" });
  const s = ctx.subscription;
  const end = s?.status === "TRIALING" ? s.trialEndsAt : s?.provider !== "stripe" && s?.plan !== "FREE" ? s?.currentPeriodEnd : null;
  if (end && end > new Date() && daysBetween(new Date(), end) <= 3) notes.push({ key: `plan:${end.toISOString().slice(0, 10)}`, title: s!.status === "TRIALING" ? "Your trial is ending" : "Your plan needs renewing", body: `${PLANS[s!.plan].name} ends on ${fmtDate(end)}.`, link: "settings/billing", permission: "billing.manage" });
  if (notes.length) await ctx.db.notification.createMany({ data: notes.map((n) => ({ ...n, link: `/b/${ctx.business.slug}/${n.link}`, businessId: ctx.businessId })), skipDuplicates: true });
  await ctx.db.notification.deleteMany({ where: { createdAt: { lt: addDays(ctx.today, -90) } } });
}

export const reminderText = (business: string, i: { number: string; customer: string; due: string; dueDate: Date | null }) =>
  `Hello ${i.customer},\nThis is a friendly reminder that ${i.due} is outstanding on invoice ${i.number}${i.dueDate ? `, due ${fmtDate(i.dueDate)}` : ""}.\nIf you have already paid, please ignore this message and accept our thanks.\n${business}`;

/** Emails the customer the invoice as a PDF. `sent` is true only if the mail server accepted it. */
export async function sendInvoiceEmail(ctx: Ctx, id: string, kind: "document" | "reminder") {
  requirePermission(ctx, "sales.manage");
  const inv = await getInvoice(ctx, id);
  if (!inv.customer?.email) throw new AppError("This customer has no email address. Add one, or share the PDF on WhatsApp.");
  if (!emailConfigured()) throw new AppError("Email is not set up on this server. Download the PDF and share it instead.");
  if (inv.status === "DRAFT" || inv.status === "VOID") throw new AppError(`A ${inv.status.toLowerCase()} document cannot be sent.`);
  const due = inv.total.minus(inv.amountPaid);
  if (kind === "reminder" && (inv.type === "QUOTATION" || due.lte(0))) throw new AppError("Nothing is due on this document.");
  const label = inv.type === "QUOTATION" ? "Quotation" : inv.type === "SALE" ? "Receipt" : "Invoice";
  const sent = await sendEmail({
    to: inv.customer.email, replyTo: ctx.business.email ?? undefined,
    subject: kind === "reminder" ? `Payment reminder: ${inv.number}` : `${label} ${inv.number} from ${ctx.business.name}`,
    text: kind === "reminder" ? reminderText(ctx.business.name, { number: inv.number, customer: inv.customer.name, due: money(due, inv.currency), dueDate: inv.dueDate }) : `Hello ${inv.customer.name},\nPlease find ${label.toLowerCase()} ${inv.number} for ${money(inv.total, inv.currency)} attached.\n${ctx.business.name}`,
    attachments: [{ filename: `${inv.number}.pdf`, content: await invoicePdf(ctx, inv) }],
  });
  if (!sent) throw new AppError("The email could not be delivered. Please try again later.", 502);
  if (kind === "reminder") await ctx.db.invoice.update({ where: { id }, data: { lastReminderAt: new Date() } });
  await audit(ctx, kind === "reminder" ? "invoice.reminder" : "invoice.email", "Invoice", id, { number: inv.number, to: inv.customer.email });
}

/** Business plan: remind customers of overdue invoices, at most once a week each. */
async function autoReminders(ctx: Ctx) {
  if (!ctx.business.autoPaymentReminders || !hasFeature(ctx.plan, "automation") || ctx.business.isDemo || !emailConfigured()) return;
  const due = await ctx.db.invoice.findMany({ where: { ...OPEN, dueDate: { lt: ctx.today }, customer: { email: { not: null } }, OR: [{ lastReminderAt: null }, { lastReminderAt: { lt: addDays(new Date(), -7) } }] }, take: 20 });
  for (const i of due) await sendInvoiceEmail(ctx, i.id, "reminder").catch((e) => log("warn", "reminder failed", { invoice: i.id, error: String(e) }));
}

async function weeklySummary(ctx: Ctx) {
  if (!ctx.business.weeklySummary || !hasFeature(ctx.plan, "automation") || ctx.business.isDemo || ctx.today.getUTCDay() !== 1) return;
  const range = { from: addDays(ctx.today, -7), to: addDays(ctx.today, -1) };
  const pl = await profitAndLoss(ctx, range);
  const r = await receivables(ctx);
  const m = (n: { toString(): string }) => money(n, ctx.business.currency);
  const owners = await ctx.db.membership.findMany({ where: { role: "OWNER" }, include: { user: { select: { email: true } } } });
  for (const o of owners) await sendEmail({ to: o.user.email, subject: `${ctx.business.name}: your week`, text: `${fmtDate(range.from)} to ${fmtDate(range.to)}\nRevenue: ${m(pl.totalRevenue)}\nExpenses: ${m(pl.totalExpenses)}\nNet profit: ${m(pl.netProfit)}\nCustomers owe you: ${m(r.total)} (${m(r.overdue)} overdue)` });
}

export async function runDaily() {
  await runBillingMaintenance();
  let ok = 0, failed = 0;
  for (const b of await systemDb.business.findMany({ select: { id: true } })) {
    try {
      // The system actor has owner rights inside this one tenant only.
      await withTenant({ businessId: b.id, userId: null, name: "Automation", role: "OWNER", source: "SYSTEM" }, async (ctx) => {
        await refreshNotifications(ctx);
        await autoReminders(ctx);
        await weeklySummary(ctx);
        await ctx.db.usageCounter.deleteMany({ where: { period: { lt: addDays(monthStart(new Date()), -400).toISOString().slice(0, 7) } } });
      });
      ok++;
    } catch (e) {
      failed++;
      await reportError(e, { job: "daily", businessId: b.id });
    }
  }
  await systemDb.rateLimit.deleteMany({ where: { resetAt: { lt: new Date() } } });
  await systemDb.errorEvent.deleteMany({ where: { createdAt: { lt: addDays(new Date(), -30) } } });
  return { ok, failed };
}
