import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { addDays } from "@/lib/dates";
import { systemDb } from "@/server/db";
import { CHARGE_PROVIDERS, stripe } from "@/server/billing/providers";
import { applyPayment, confirmCharge, priceFor, processWebhook, runBillingMaintenance, scheduleChange, startCheckout } from "@/server/billing/service";
import { rateLimit } from "@/server/rate-limit";
import { makeBusiness } from "./helpers";

afterEach(() => vi.unstubAllGlobals());
const reply = (data: unknown) => vi.stubGlobal("fetch", vi.fn(async () => Response.json({ status: true, data })));
const sub = (id: string) => systemDb.subscription.findUniqueOrThrow({ where: { businessId: id } });
const charge = (businessId: string, plan: "STARTER" | "PROFESSIONAL", amount: number) => systemDb.billingPayment.create({ data: { businessId, plan, amount, currency: "USD", provider: "paystack", reference: `t_${Math.random()}` } });
const days = (d: Date | null) => Math.round((d!.getTime() - Date.now()) / 86_400_000);

describe("webhook signatures", () => {
  it("accepts only genuine Paystack, Flutterwave and Stripe events", () => {
    const raw = JSON.stringify({ event: "charge.success", data: { id: 1, reference: "r1" } });
    const sig = createHmac("sha512", "sk_test_paystack").update(raw).digest("hex");
    expect(CHARGE_PROVIDERS.paystack.parseWebhook(raw, new Headers({ "x-paystack-signature": sig }))?.reference).toBe("r1");
    expect(CHARGE_PROVIDERS.paystack.parseWebhook(raw + " ", new Headers({ "x-paystack-signature": sig }))).toBeNull();
    expect(CHARGE_PROVIDERS.paystack.parseWebhook(raw, new Headers())).toBeNull();
    expect(CHARGE_PROVIDERS.flutterwave.parseWebhook(raw, new Headers({ "verif-hash": "nope" }))).toBeNull();
    expect(CHARGE_PROVIDERS.flutterwave.parseWebhook(JSON.stringify({ event: "charge.completed", data: { id: 2, tx_ref: "r2" } }), new Headers({ "verif-hash": "flw_hash" }))?.reference).toBe("r2");
    const ev = JSON.stringify({ id: "evt_1", object: "event", type: "invoice.paid", data: { object: {} } });
    const header = stripe().webhooks.generateTestHeaderString({ payload: ev, secret: "whsec_test" });
    expect(stripe().webhooks.constructEvent(ev, header, "whsec_test").id).toBe("evt_1");
    expect(() => stripe().webhooks.constructEvent(ev + " ", header, "whsec_test")).toThrow();
  });
  it("processes each event once and retries failures", async () => {
    const id = `e${Math.random()}`, fn = vi.fn().mockRejectedValueOnce(new Error("db down")).mockResolvedValue(undefined);
    await expect(processWebhook("paystack", id, "t", fn)).rejects.toThrow("db down");
    await processWebhook("paystack", id, "t", fn); await processWebhook("paystack", id, "t", fn);
    expect(fn).toHaveBeenCalledTimes(2);
  });
});

describe("subscriptions", () => {
  it("activates a verified payment exactly once, then extends on renewal", async () => {
    const { business } = await makeBusiness("FREE");
    const p = await charge(business.id, "STARTER", 10);
    reply({ status: "success", amount: 1000, currency: "USD" });
    expect(await Promise.all([1, 2, 3].map(() => confirmCharge(p.reference)))).toEqual(["paid", "paid", "paid"]);
    const s = await sub(business.id);
    expect(s.plan).toBe("STARTER"); expect(days(s.currentPeriodEnd)).toBeLessThanOrEqual(31);
    await applyPayment((await charge(business.id, "STARTER", 10)).id);
    expect(days((await sub(business.id)).currentPeriodEnd)).toBeGreaterThan(57);
  });
  it("rejects a payment with the wrong amount or currency", async () => {
    const { business } = await makeBusiness("FREE");
    for (const data of [{ status: "success", amount: 100, currency: "USD" }, { status: "success", amount: 1000, currency: "NGN" }]) {
      reply(data);
      expect(await confirmCharge((await charge(business.id, "STARTER", 10)).reference)).toBe("failed");
    }
    expect((await sub(business.id)).plan).toBe("FREE");
  });
  it("credits unused time when upgrading", async () => {
    const { business } = await makeBusiness("FREE");
    await applyPayment((await charge(business.id, "STARTER", 10)).id);
    await applyPayment((await charge(business.id, "PROFESSIONAL", 25)).id);
    const s = await sub(business.id);
    expect(s.plan).toBe("PROFESSIONAL"); expect(days(s.currentPeriodEnd)).toBeGreaterThanOrEqual(38);
  });
  it("downgrades at period end, not before", async () => {
    const { as, business } = await makeBusiness("PROFESSIONAL");
    await expect(as((c) => startCheckout(c, "STARTER", "paystack", "a@b.co"))).rejects.toThrow(/lower plan/);
    await expect(as((c) => scheduleChange(c, "STARTER"), "MANAGER")).rejects.toThrow(/permission/);
    await as((c) => scheduleChange(c, "FREE"));
    expect(await sub(business.id)).toMatchObject({ plan: "PROFESSIONAL", pendingPlan: "FREE" });
    await runBillingMaintenance(addDays(new Date(), 21));
    expect(await sub(business.id)).toMatchObject({ plan: "FREE", pendingPlan: null });
  });
  it("prices by country, then by default", async () => {
    await systemDb.planPrice.upsert({ where: { plan_country: { plan: "STARTER", country: "NG" } }, create: { plan: "STARTER", country: "NG", currency: "NGN", amount: 9000 }, update: {} });
    expect(await priceFor("STARTER", "NG")).toEqual({ amount: 9000, currency: "NGN" });
    expect(await priceFor("STARTER", "LR")).toEqual({ amount: 10, currency: "USD" });
  });
});

it("rate limits by key", async () => {
  const k = `k${Math.random()}`;
  const r = await Promise.allSettled(Array.from({ length: 8 }, () => rateLimit(k, 5, 60)));
  expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(5);
});
