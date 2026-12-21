import "server-only";
import { randomBytes } from "node:crypto";
import type Stripe from "stripe";
import type { Plan, Prisma, Subscription } from "@/generated/prisma/client";
import { addDays, addMonths } from "@/lib/dates";
import { fmtDate } from "@/lib/format";
import { D, type Num } from "@/lib/money";
import { PLAN_ORDER, PLANS, type PlanName } from "@/lib/permissions";
import { requirePermission, withTenant, type Actor, type Ctx } from "../context";
import { systemDb } from "../db";
import { APP_URL } from "../env";
import { AppError } from "../errors";
import { reportError } from "../log";
import { effectivePlan, upgradeCreditDays } from "./plan";
import { CHARGE_PROVIDERS, fromStripeAmount, stripe, stripeCheckout, stripeConfigured, stripeSwapPrice } from "./providers";

export interface Price { amount: number; currency: string }
const rank = (p: PlanName) => PLAN_ORDER.indexOf(p);

/** Country price, then the "*" price, then the USD price in code. */
export async function priceFor(plan: PlanName, country: string): Promise<Price> {
  if (plan === "FREE") return { amount: 0, currency: "USD" };
  const rows = await systemDb.planPrice.findMany({ where: { plan, country: { in: [country, "*"] } } });
  const r = rows.find((x) => x.country === country) ?? rows.find((x) => x.country === "*");
  return r ? { amount: r.amount.toNumber(), currency: r.currency } : { amount: PLANS[plan].usd, currency: "USD" };
}

export function availableProviders(currency: string) {
  return [
    ...Object.values(CHARGE_PROVIDERS).filter((p) => p.configured() && p.currencies.includes(currency)).map((p) => ({ id: p.id as string, label: p.label })),
    ...(stripeConfigured() ? [{ id: "stripe", label: "Stripe: card, renews automatically" }] : []),
  ];
}

export const isPaidActive = (s: Subscription | null) => !!s && s.status !== "TRIALING" && s.plan !== "FREE" && !!s.currentPeriodEnd && s.currentPeriodEnd > new Date();

/** Starts a purchase, renewal or upgrade. Returns where to send the browser, or null if done. */
export async function startCheckout(ctx: Ctx, plan: PlanName, provider: string, email: string): Promise<string | null> {
  requirePermission(ctx, "billing.manage");
  if (ctx.business.isDemo) throw new AppError("The demo workspace cannot be subscribed. Create your own business first.");
  if (plan === "FREE") throw new AppError("Choose a paid plan.");
  const sub = ctx.subscription;
  const price = await priceFor(plan, ctx.business.country);
  if (isPaidActive(sub) && rank(plan) < rank(sub!.plan)) throw new AppError("To move to a lower plan, use “Switch at period end”.");

  if (sub?.providerSubscriptionId && isPaidActive(sub)) {
    if (plan === sub.plan) throw new AppError("This plan renews automatically.");
    await stripeSwapPrice(sub.providerSubscriptionId, price.amount, price.currency, true);
    await systemDb.subscription.update({ where: { businessId: ctx.businessId }, data: { plan, pendingPlan: null, status: "ACTIVE" } });
    await logBilling(ctx.businessId, ctx, "subscription.upgrade", { from: sub.plan, to: plan });
    return null;
  }
  if (!availableProviders(price.currency).some((p) => p.id === provider)) throw new AppError("This payment method is not available for your country.");
  if (provider === "stripe" && isPaidActive(sub)) {
    // Stripe starts its own monthly cycle, which would discard time already paid for.
    throw new AppError(`You have paid time left until ${fmtDate(sub!.currentPeriodEnd)}. Use another method now, or switch to automatic card payments after that date.`);
  }
  const reference = `abm_${randomBytes(12).toString("hex")}`;
  // Written outside the tenant transaction: tenants cannot write billing records.
  await systemDb.billingPayment.create({ data: { businessId: ctx.businessId, plan, amount: price.amount, currency: price.currency, provider, reference } });
  const back = `${APP_URL}/b/${ctx.business.slug}/settings/billing`;
  const req = { reference, ...price, email, customerName: ctx.name, plan, businessId: ctx.businessId, returnUrl: `${APP_URL}/api/billing/return?ref=${reference}`, cancelUrl: back };
  return provider === "stripe" ? stripeCheckout(req, sub?.provider === "stripe" ? sub.providerCustomerId : null) : CHARGE_PROVIDERS[provider as "paystack" | "flutterwave"].checkout(req);
}

/** Downgrades (including to Free) take effect when the paid period ends. */
export async function scheduleChange(ctx: Ctx, plan: PlanName) {
  requirePermission(ctx, "billing.manage");
  const sub = ctx.subscription;
  if (!isPaidActive(sub)) throw new AppError("There is no paid plan to change.");
  if (ctx.business.isDemo) throw new AppError("The demo workspace plan cannot be changed.");
  const undo = plan === sub!.plan;
  if (!undo && rank(plan) > rank(sub!.plan)) throw new AppError("Upgrades start immediately. Choose a payment method.");
  if (sub!.providerSubscriptionId) {
    if (plan === "FREE") await stripe().subscriptions.update(sub!.providerSubscriptionId, { cancel_at_period_end: true });
    else {
      const p = await priceFor(plan, ctx.business.country);
      await stripeSwapPrice(sub!.providerSubscriptionId, p.amount, p.currency, false);
    }
  }
  await systemDb.subscription.update({ where: { businessId: ctx.businessId }, data: { pendingPlan: undo ? null : plan } });
  await logBilling(ctx.businessId, ctx, undo ? "subscription.change_cancelled" : "subscription.change_scheduled", { from: sub!.plan, to: plan });
}

const logBilling = (businessId: string, who: Pick<Actor, "userId" | "name" | "source"> | null, action: string, details: Prisma.InputJsonValue) =>
  systemDb.auditLog.create({ data: { businessId, userId: who?.userId ?? null, actorName: who?.name ?? "Billing", source: who?.source ?? "SYSTEM", action, entity: "Subscription", entityId: businessId, details } });

/** Period bought by one payment: renewals extend, upgrades start now and convert unused time. */
export function nextPeriod(sub: Subscription | null, plan: PlanName, oldMonthly: Num, newMonthly: Num, now = new Date()) {
  const active = !!sub && sub.status === "ACTIVE" && sub.plan !== "FREE" && !!sub.currentPeriodEnd && sub.currentPeriodEnd > now;
  if (active && sub.plan === plan) return { start: sub.currentPeriodEnd!, end: addMonths(sub.currentPeriodEnd!, 1) };
  const credit = active ? upgradeCreditDays(sub.currentPeriodEnd, oldMonthly, newMonthly, now) : 0;
  return { start: now, end: addDays(addMonths(now, 1), credit) };
}

/** Grants the plan for a payment exactly once, however many times it is confirmed. */
export async function applyPayment(paymentId: string, extra: Prisma.SubscriptionUncheckedUpdateInput = {}, period?: { start: Date; end: Date }) {
  return systemDb.$transaction(async (db) => {
    const { businessId } = await db.billingPayment.findUniqueOrThrow({ where: { id: paymentId } });
    await db.$queryRaw`SELECT "businessId" FROM "Subscription" WHERE "businessId" = ${businessId} FOR UPDATE`;
    const p = await db.billingPayment.findUniqueOrThrow({ where: { id: paymentId } });
    if (p.status === "PAID") return false;
    const sub = await db.subscription.findUnique({ where: { businessId } });
    const biz = await db.business.findUniqueOrThrow({ where: { id: businessId } });
    // Credit only what was really paid for the running period, in the same currency.
    const last = sub ? await db.billingPayment.findFirst({ where: { businessId, status: "PAID", plan: sub.plan, currency: p.currency }, orderBy: { paidAt: "desc" } }) : null;
    const { start, end } = period ?? nextPeriod(sub, p.plan, last?.amount ?? 0, (await priceFor(p.plan, biz.country)).amount);
    await db.billingPayment.update({ where: { id: p.id }, data: { status: "PAID", paidAt: new Date(), periodStart: start, periodEnd: end } });
    const data = { plan: p.plan, status: "ACTIVE" as const, trialEndsAt: null, currentPeriodStart: start < new Date() ? start : (sub?.currentPeriodStart ?? start), currentPeriodEnd: end, pendingPlan: null, provider: p.provider };
    await db.subscription.upsert({ where: { businessId }, create: { businessId, ...data, ...(extra as object) }, update: { ...data, ...extra } });
    await db.auditLog.create({ data: { businessId, actorName: "Billing", source: "SYSTEM", action: "subscription.paid", entity: "Subscription", entityId: businessId, details: { plan: p.plan, amount: p.amount.toString(), currency: p.currency, provider: p.provider } } });
    return true;
  });
}

/** Asks the provider for the truth, then checks the amount and currency against our own record. */
export async function confirmCharge(reference: string): Promise<"paid" | "failed" | "pending"> {
  const p = await systemDb.billingPayment.findUnique({ where: { reference } });
  if (!p) return "failed";
  if (p.status === "PAID") return "paid";
  if (!(p.provider in CHARGE_PROVIDERS)) return "pending"; // Stripe confirms through its signed webhook
  const v = await CHARGE_PROVIDERS[p.provider as "paystack" | "flutterwave"].verify(reference);
  if (v.status === "pending") return "pending";
  const matches = v.currency === p.currency && D(v.amount).gte(p.amount);
  if (v.status === "paid" && matches) {
    await applyPayment(p.id);
    return "paid";
  }
  if (v.status === "paid") await reportError(new Error("Subscription payment amount mismatch"), { reference, expected: `${p.currency} ${p.amount}`, got: `${v.currency} ${v.amount}` });
  await systemDb.billingPayment.updateMany({ where: { id: p.id, status: "PENDING" }, data: { status: "FAILED", note: v.status === "paid" ? "Amount or currency did not match" : null } });
  return "failed";
}

/** Runs `handle` once per event. A failure is recorded and rethrown so the provider retries. */
export async function processWebhook(provider: string, eventId: string, type: string, handle: () => Promise<void>) {
  const ev = await systemDb.webhookEvent.upsert({ where: { provider_eventId: { provider, eventId } }, create: { provider, eventId, type }, update: {} });
  if (ev.processedAt) return;
  try {
    await handle();
    await systemDb.webhookEvent.update({ where: { id: ev.id }, data: { processedAt: new Date(), error: null } });
  } catch (err) {
    await systemDb.webhookEvent.update({ where: { id: ev.id }, data: { error: String(err).slice(0, 1000) } });
    throw err;
  }
}

export async function handleStripeEvent(event: Stripe.Event) {
  const idOf = (x: string | { id: string } | null | undefined) => (typeof x === "string" ? x : (x?.id ?? null));
  const periodOf = async (subId: string) => {
    const item = (await stripe().subscriptions.retrieve(subId)).items.data[0]!;
    return { start: new Date(item.current_period_start * 1000), end: new Date(item.current_period_end * 1000) };
  };
  switch (event.type) {
    case "checkout.session.completed": {
      const s = event.data.object;
      const subId = idOf(s.subscription);
      if (s.payment_status !== "paid" || !s.client_reference_id || !subId) return;
      const p = await systemDb.billingPayment.findUnique({ where: { reference: s.client_reference_id } });
      if (!p) return;
      const currency = (s.currency ?? "").toUpperCase();
      if (currency !== p.currency || fromStripeAmount(s.amount_total ?? 0, currency).lt(p.amount)) throw new Error("Stripe checkout amount mismatch");
      await applyPayment(p.id, { providerCustomerId: idOf(s.customer), providerSubscriptionId: subId }, await periodOf(subId));
      return;
    }
    case "invoice.paid": {
      const inv = event.data.object;
      if (inv.billing_reason === "subscription_create") return; // handled by checkout.session.completed
      const subId = idOf(inv.parent?.subscription_details?.subscription);
      const sub = subId ? await systemDb.subscription.findUnique({ where: { providerSubscriptionId: subId } }) : null;
      if (!sub || !inv.id) return;
      const plan: Plan = inv.billing_reason === "subscription_cycle" ? (sub.pendingPlan ?? sub.plan) : sub.plan;
      const currency = inv.currency.toUpperCase();
      const p = await systemDb.billingPayment.upsert({ where: { reference: inv.id }, create: { businessId: sub.businessId, plan, amount: fromStripeAmount(inv.amount_paid, currency), currency, provider: "stripe", reference: inv.id }, update: {} });
      await applyPayment(p.id, inv.billing_reason === "subscription_cycle" ? {} : { pendingPlan: sub.pendingPlan }, await periodOf(subId!));
      return;
    }
    case "invoice.payment_failed": {
      const subId = idOf(event.data.object.parent?.subscription_details?.subscription);
      if (subId) await systemDb.subscription.updateMany({ where: { providerSubscriptionId: subId }, data: { status: "PAST_DUE" } });
      return;
    }
    case "customer.subscription.deleted":
      await systemDb.subscription.updateMany({ where: { providerSubscriptionId: event.data.object.id }, data: { plan: "FREE", status: "ACTIVE", pendingPlan: null, currentPeriodEnd: null, providerSubscriptionId: null } });
      return;
  }
}

/** Daily: applies scheduled changes, ends lapsed plans and re-checks payments whose webhook never came. */
export async function runBillingMaintenance(now = new Date()) {
  const pending = await systemDb.billingPayment.findMany({ where: { status: "PENDING", createdAt: { gt: addDays(now, -3) }, provider: { in: Object.keys(CHARGE_PROVIDERS) } }, take: 200 });
  for (const p of pending) await confirmCharge(p.reference).catch((e) => reportError(e, { reference: p.reference }));
  const subs = await systemDb.subscription.findMany({ where: { plan: { not: "FREE" }, providerSubscriptionId: null } });
  for (const s of subs) {
    if (s.status === "ACTIVE" && s.pendingPlan && s.currentPeriodEnd && s.currentPeriodEnd <= now) {
      await systemDb.subscription.update({ where: { businessId: s.businessId }, data: { plan: s.pendingPlan, pendingPlan: null, ...(s.pendingPlan === "FREE" ? { currentPeriodEnd: null } : {}) } });
      await logBilling(s.businessId, null, "subscription.change_applied", { from: s.plan, to: s.pendingPlan });
    } else if (effectivePlan(s, now) === "FREE") {
      await systemDb.subscription.update({ where: { businessId: s.businessId }, data: { plan: "FREE", status: "ACTIVE", pendingPlan: null, trialEndsAt: null, currentPeriodEnd: null } });
      await logBilling(s.businessId, null, s.status === "TRIALING" ? "subscription.trial_ended" : "subscription.expired", { from: s.plan });
    }
  }
}

export const billingOverview = (actor: Actor) =>
  withTenant(actor, async (ctx) => {
    requirePermission(ctx, "billing.manage");
    return { subscription: ctx.subscription, plan: ctx.plan, country: ctx.business.country, isDemo: ctx.business.isDemo, history: await ctx.db.billingPayment.findMany({ where: { status: { not: "PENDING" } }, orderBy: { createdAt: "desc" }, take: 50 }) };
  });
