import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import Stripe from "stripe";
import { D, type Num } from "@/lib/money";
import type { PlanName } from "@/lib/permissions";
import { PLANS } from "@/lib/permissions";
import { AppError } from "../errors";

export interface CheckoutRequest {
  reference: string; amount: Num; currency: string; email: string; customerName: string; plan: PlanName; businessId: string; returnUrl: string; cancelUrl: string;
}
export interface VerifiedCharge { status: "paid" | "failed" | "pending"; amount: Num; currency: string }

/** A provider that charges once per period: cards, bank transfer and mobile money. */
export interface ChargeProvider {
  id: "paystack" | "flutterwave";
  label: string;
  currencies: string[];
  configured(): boolean;
  checkout(r: CheckoutRequest): Promise<string>;
  verify(reference: string): Promise<VerifiedCharge>;
  /** Returns null if the signature is wrong. */
  parseWebhook(raw: string, headers: Headers): { eventId: string; type: string; reference: string | null } | null;
}

const safeEqual = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

async function call(url: string, key: string, body?: unknown) {
  const res = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  return { ok: res.ok, status: res.status, data: json?.data as Record<string, unknown> | undefined };
}
const unavailable = (name: string) => new AppError(`${name} could not start the payment. Please try again or choose another method.`, 502);

export const paystack: ChargeProvider = {
  id: "paystack", label: "Paystack: card, bank or mobile money",
  currencies: ["NGN", "GHS", "ZAR", "KES", "XOF", "USD"],
  configured: () => !!process.env.PAYSTACK_SECRET_KEY,
  async checkout(r) {
    const res = await call("https://api.paystack.co/transaction/initialize", process.env.PAYSTACK_SECRET_KEY!, {
      email: r.email, amount: D(r.amount).times(100).toFixed(0), currency: r.currency, reference: r.reference, callback_url: r.returnUrl,
      metadata: { businessId: r.businessId, plan: r.plan, cancel_action: r.cancelUrl },
    });
    if (!res.ok || typeof res.data?.authorization_url !== "string") throw unavailable("Paystack");
    return res.data.authorization_url;
  },
  async verify(reference) {
    const res = await call(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, process.env.PAYSTACK_SECRET_KEY!);
    if (!res.ok || !res.data) {
      if (res.status >= 500 || res.status === 401) throw new Error(`Paystack verification failed with HTTP ${res.status}`);
      return { status: "pending", amount: 0, currency: "" };
    }
    const s = res.data.status;
    return { status: s === "success" ? "paid" : s === "failed" || s === "reversed" ? "failed" : "pending", amount: D(String(res.data.amount ?? 0)).div(100), currency: String(res.data.currency ?? "") };
  },
  parseWebhook(raw, headers) {
    const sig = headers.get("x-paystack-signature") ?? "";
    const key = process.env.PAYSTACK_SECRET_KEY;
    if (!key || !safeEqual(sig, createHmac("sha512", key).update(raw).digest("hex"))) return null;
    const e = JSON.parse(raw) as { event: string; data?: { id?: number | string; reference?: string } };
    return { eventId: `${e.event}:${e.data?.id ?? e.data?.reference}`, type: e.event, reference: e.event === "charge.success" ? (e.data?.reference ?? null) : null };
  },
};

export const flutterwave: ChargeProvider = {
  id: "flutterwave", label: "Flutterwave: card or mobile money",
  currencies: ["NGN", "GHS", "KES", "UGX", "TZS", "RWF", "ZMW", "XOF", "XAF", "ZAR", "MWK", "SLE", "EGP", "USD"],
  configured: () => !!(process.env.FLUTTERWAVE_SECRET_KEY && process.env.FLUTTERWAVE_WEBHOOK_HASH),
  async checkout(r) {
    const res = await call("https://api.flutterwave.com/v3/payments", process.env.FLUTTERWAVE_SECRET_KEY!, {
      tx_ref: r.reference, amount: D(r.amount).toFixed(2), currency: r.currency, redirect_url: r.returnUrl,
      customer: { email: r.email, name: r.customerName }, meta: { businessId: r.businessId, plan: r.plan },
      customizations: { title: "AI Business Manager Africa", description: `${PLANS[r.plan].name} plan, 1 month` },
    });
    if (!res.ok || typeof res.data?.link !== "string") throw unavailable("Flutterwave");
    return res.data.link;
  },
  async verify(reference) {
    const res = await call(`https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(reference)}`, process.env.FLUTTERWAVE_SECRET_KEY!);
    if (!res.ok || !res.data) {
      if (res.status >= 500 || res.status === 401) throw new Error(`Flutterwave verification failed with HTTP ${res.status}`);
      return { status: "pending", amount: 0, currency: "" };
    }
    const s = res.data.status;
    return { status: s === "successful" ? "paid" : s === "failed" ? "failed" : "pending", amount: D(String(res.data.amount ?? 0)), currency: String(res.data.currency ?? "") };
  },
  parseWebhook(raw, headers) {
    const expected = process.env.FLUTTERWAVE_WEBHOOK_HASH;
    if (!expected || !safeEqual(headers.get("verif-hash") ?? "", expected)) return null;
    const e = JSON.parse(raw) as { event?: string; data?: { id?: number | string; tx_ref?: string } };
    return { eventId: `${e.event}:${e.data?.id ?? e.data?.tx_ref}`, type: e.event ?? "unknown", reference: e.event === "charge.completed" ? (e.data?.tx_ref ?? null) : null };
  },
};

export const CHARGE_PROVIDERS = { paystack, flutterwave } as const;

// ── Stripe (card subscriptions that renew automatically) ────────────────────

let stripeClient: Stripe | undefined;
export const stripeConfigured = () => !!(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET);
export const stripe = () => (stripeClient ??= new Stripe(process.env.STRIPE_SECRET_KEY!));

const ZERO_DECIMAL = new Set(["BIF", "DJF", "GNF", "KMF", "MGA", "RWF", "XAF", "XOF"]);
export const toStripeAmount = (amount: Num, currency: string) => D(amount).times(ZERO_DECIMAL.has(currency) ? 1 : 100).toDecimalPlaces(0).toNumber();
export const fromStripeAmount = (amount: number, currency: string) => D(amount).div(ZERO_DECIMAL.has(currency) ? 1 : 100);

export async function stripeCheckout(r: CheckoutRequest, customerId?: string | null) {
  const s = await stripe().checkout.sessions.create({
    mode: "subscription", client_reference_id: r.reference,
    ...(customerId ? { customer: customerId } : { customer_email: r.email }),
    line_items: [{ quantity: 1, price_data: { currency: r.currency.toLowerCase(), unit_amount: toStripeAmount(r.amount, r.currency), recurring: { interval: "month" }, product_data: { name: `AI Business Manager Africa: ${PLANS[r.plan].name}` } } }],
    subscription_data: { metadata: { businessId: r.businessId } },
    metadata: { businessId: r.businessId, plan: r.plan },
    success_url: r.returnUrl, cancel_url: r.cancelUrl,
  });
  if (!s.url) throw unavailable("Stripe");
  return s.url;
}

export async function stripeSwapPrice(subscriptionId: string, amount: Num, currency: string, prorate: boolean) {
  const sub = await stripe().subscriptions.retrieve(subscriptionId);
  const item = sub.items.data[0]!;
  await stripe().subscriptions.update(subscriptionId, {
    items: [{ id: item.id, price_data: { currency: currency.toLowerCase(), product: String(item.price.product), unit_amount: toStripeAmount(amount, currency), recurring: { interval: "month" } } }],
    proration_behavior: prorate ? "always_invoice" : "none",
    ...(prorate ? { payment_behavior: "error_if_incomplete" as const } : {}),
    cancel_at_period_end: false,
  });
}
