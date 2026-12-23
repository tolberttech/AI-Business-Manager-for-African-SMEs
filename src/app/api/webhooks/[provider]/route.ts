import { CHARGE_PROVIDERS, stripe, stripeConfigured } from "@/server/billing/providers";
import { confirmCharge, handleStripeEvent, processWebhook } from "@/server/billing/service";
import { reportError } from "@/server/log";
import type Stripe from "stripe";

const reply = (status: number, message: string) => new Response(message, { status });

/** Signatures are checked against the raw body. A 500 makes the provider send the event again. */
export async function POST(req: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const raw = await req.text();
  try {
    if (provider === "stripe") {
      if (!stripeConfigured()) return reply(404, "Not configured");
      let event: Stripe.Event;
      try { event = stripe().webhooks.constructEvent(raw, req.headers.get("stripe-signature") ?? "", process.env.STRIPE_WEBHOOK_SECRET!); } catch { return reply(400, "Bad signature"); }
      await processWebhook("stripe", event.id, event.type, () => handleStripeEvent(event));
      return reply(200, "ok");
    }
    if (!Object.hasOwn(CHARGE_PROVIDERS, provider)) return reply(404, "Unknown provider");
    const p = CHARGE_PROVIDERS[provider as keyof typeof CHARGE_PROVIDERS];
    if (!p.configured()) return reply(404, "Not configured");
    const e = p.parseWebhook(raw, req.headers);
    if (!e) return reply(401, "Bad signature");
    // The event only says "look at this payment". The provider's API is asked for the truth.
    await processWebhook(provider, e.eventId, e.type, async () => {
      if (e.reference && (await confirmCharge(e.reference)) === "pending") throw new Error(`Payment ${e.reference} is not settled yet`);
    });
    return reply(200, "ok");
  } catch (e) {
    await reportError(e, { source: "webhook", provider });
    return reply(500, "Try again");
  }
}
