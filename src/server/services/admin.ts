import "server-only";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { COUNTRIES } from "@/lib/countries";
import { addDays } from "@/lib/dates";
import { fmtDate, money } from "@/lib/format";
import { D } from "@/lib/money";
import { zCurrency, zDate, zId, zMoney, zText } from "@/lib/validation";
import { applyPayment, isPaidActive } from "../billing/service";
import { systemDb } from "../db";
import { AppError, notFound } from "../errors";

/**
 * Platform administration. Callers must have passed `requireAdmin`. Admins manage subscriptions
 * and prices; a business's books, customers and conversations are deliberately not shown here.
 */
interface Admin { id: string; name: string }
const zPaid = z.enum(["STARTER", "PROFESSIONAL", "BUSINESS"]);

const logAdmin = (businessId: string, a: Admin, action: string, details: object) =>
  systemDb.auditLog.create({ data: { businessId, userId: a.id, actorName: a.name, source: "ADMIN", action, entity: "Subscription", entityId: businessId, details } });

export async function adminOverview() {
  const now = new Date();
  const live = { status: "ACTIVE" as const, plan: { not: "FREE" as const }, currentPeriodEnd: { gt: now }, business: { isDemo: false } };
  const [users, businesses, trials, paid, newWeek, errors, failedHooks] = await Promise.all([
    systemDb.user.count(), systemDb.business.count({ where: { isDemo: false } }), systemDb.subscription.count({ where: { status: "TRIALING", trialEndsAt: { gt: now } } }),
    systemDb.subscription.findMany({ where: live, select: { plan: true, businessId: true } }), systemDb.business.count({ where: { isDemo: false, createdAt: { gt: addDays(now, -7) } } }),
    systemDb.errorEvent.count({ where: { createdAt: { gt: addDays(now, -1) } } }), systemDb.webhookEvent.count({ where: { processedAt: null } }),
  ]);
  // What each running plan last paid, by currency. Complimentary plans count as zero.
  const last = await systemDb.billingPayment.findMany({ where: { status: "PAID", periodEnd: { gt: now }, businessId: { in: paid.map((p) => p.businessId) } }, orderBy: { paidAt: "desc" }, distinct: ["businessId"] });
  const mrr = new Map<string, ReturnType<typeof D>>();
  for (const p of last) mrr.set(p.currency, (mrr.get(p.currency) ?? D(0)).plus(p.amount));
  const byPlan = Object.fromEntries((["STARTER", "PROFESSIONAL", "BUSINESS"] as const).map((p) => [p, paid.filter((x) => x.plan === p).length]));
  return { users, businesses, trials, paying: paid.length, newWeek, errors, failedHooks, byPlan, mrr: [...mrr].map(([c, a]) => money(a, c)) };
}

const PAGE = 30;
export async function adminBusinesses(q: string | undefined, page: number) {
  const where = { isDemo: false, ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" as const } }, { slug: { contains: q, mode: "insensitive" as const } }, { memberships: { some: { user: { email: { contains: q, mode: "insensitive" as const } } } } }] } : {}) };
  const [rows, n] = await Promise.all([systemDb.business.findMany({ where, select: { id: true, name: true, country: true, createdAt: true, subscription: true, _count: { select: { memberships: true } } }, orderBy: { createdAt: "desc" }, take: PAGE, skip: (page - 1) * PAGE }), systemDb.business.count({ where })]);
  return { rows, pages: Math.ceil(n / PAGE) };
}
export async function adminBusiness(id: string) {
  const b = await systemDb.business.findUnique({ where: { id }, select: { id: true, name: true, country: true, createdAt: true, isDemo: true, subscription: true, memberships: { where: { role: "OWNER" }, select: { user: { select: { name: true, email: true } } } }, billing: { orderBy: { createdAt: "desc" }, take: 50 } } });
  if (!b) throw notFound("Business");
  const log = await systemDb.auditLog.findMany({ where: { businessId: id, entity: "Subscription" }, orderBy: { createdAt: "desc" }, take: 30 });
  return { ...b, log };
}
async function editable(businessId: string) {
  const b = await systemDb.business.findUnique({ where: { id: businessId }, include: { subscription: true } });
  if (!b || b.isDemo) throw notFound("Business");
  if (b.subscription?.providerSubscriptionId) throw new AppError("This plan renews through Stripe. Change or cancel it in Stripe first, so the customer isn't charged for something else.");
  return b;
}

export const GrantInput = z.object({ businessId: zId, plan: zPaid, until: zDate, reason: zText(300) });
export async function grantPlan(a: Admin, i: z.infer<typeof GrantInput>) {
  if (i.until <= new Date()) throw new AppError("Choose a date in the future.");
  const b = await editable(i.businessId);
  const data = { plan: i.plan, status: "ACTIVE" as const, trialEndsAt: null, pendingPlan: null, currentPeriodStart: new Date(), currentPeriodEnd: addDays(i.until, 1), provider: "admin" };
  await systemDb.subscription.upsert({ where: { businessId: b.id }, create: { businessId: b.id, ...data }, update: data });
  await logAdmin(b.id, a, "subscription.granted", { plan: i.plan, until: fmtDate(i.until), reason: i.reason });
}
export const TrialInput = z.object({ businessId: zId, days: z.coerce.number().int().min(1).max(90), reason: zText(300) });
export async function extendTrial(a: Admin, i: z.infer<typeof TrialInput>) {
  const b = await editable(i.businessId), s = b.subscription;
  if (isPaidActive(s)) throw new AppError("This business is on a paid plan, not a trial.");
  const base = s?.status === "TRIALING" && s.trialEndsAt && s.trialEndsAt > new Date() ? s.trialEndsAt : new Date();
  const plan = s && s.plan !== "FREE" ? s.plan : ("PROFESSIONAL" as const);
  const data = { plan, status: "TRIALING" as const, trialEndsAt: addDays(base, i.days), pendingPlan: null, currentPeriodEnd: null };
  await systemDb.subscription.upsert({ where: { businessId: b.id }, create: { businessId: b.id, ...data }, update: data });
  await logAdmin(b.id, a, "subscription.trial_extended", { days: i.days, reason: i.reason });
}
export const EndInput = z.object({ businessId: zId, reason: zText(300) });
export async function endPlan(a: Admin, i: z.infer<typeof EndInput>) {
  const b = await editable(i.businessId);
  await systemDb.subscription.update({ where: { businessId: b.id }, data: { plan: "FREE", status: "ACTIVE", trialEndsAt: null, currentPeriodEnd: null, pendingPlan: null } });
  await logAdmin(b.id, a, "subscription.ended", { from: b.subscription?.plan ?? "FREE", reason: i.reason });
}
/** For bank transfers and mobile money received outside the payment providers. Buys one month. */
export const ManualInput = z.object({ businessId: zId, plan: zPaid, amount: zMoney, currency: zCurrency, note: zText(300) });
export async function recordManualPayment(a: Admin, i: z.infer<typeof ManualInput>) {
  const b = await editable(i.businessId);
  const p = await systemDb.billingPayment.create({ data: { businessId: b.id, plan: i.plan, amount: i.amount, currency: i.currency, provider: "manual", reference: `man_${randomBytes(10).toString("hex")}`, note: i.note } });
  await applyPayment(p.id);
  await logAdmin(b.id, a, "subscription.manual_payment", { plan: i.plan, amount: money(i.amount, i.currency), note: i.note });
}

export const adminPrices = () => systemDb.planPrice.findMany({ orderBy: [{ country: "asc" }, { amount: "asc" }] });
export const PriceInput = z.object({ plan: zPaid, country: z.string().refine((c) => c === "*" || COUNTRIES.some((x) => x.code === c), "Choose a country"), currency: zCurrency, amount: zMoney });
export async function savePrice(i: z.infer<typeof PriceInput>) {
  await systemDb.planPrice.upsert({ where: { plan_country: { plan: i.plan, country: i.country } }, create: i, update: { currency: i.currency, amount: i.amount } });
}
export async function deletePrice(id: string) { await systemDb.planPrice.deleteMany({ where: { id } }); }

export const adminHealth = async () => ({
  hooks: await systemDb.webhookEvent.findMany({ orderBy: { createdAt: "desc" }, take: 40 }),
  errors: await systemDb.errorEvent.findMany({ orderBy: { createdAt: "desc" }, take: 40 }),
});
