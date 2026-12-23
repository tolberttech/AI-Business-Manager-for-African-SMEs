import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader, Stat } from "@/components/bits";
import { PlanPicker } from "@/components/plan-picker";
import { SettingsTabs } from "@/components/section-tabs";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { fmtDate, money, titleCase } from "@/lib/format";
import { PLAN_ORDER, PLANS } from "@/lib/permissions";
import { aiUsage } from "@/server/ai/assistant";
import { availableProviders, billingOverview, isPaidActive, priceFor } from "@/server/billing/service";
import { SUPPORT_EMAIL } from "@/server/env";
import { orNotFound } from "@/server/page";
import { getActor, pageCtx, requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Plan and billing" };
const NOTICE: Record<string, [string, string]> = { paid: ["bg-success-soft text-accent-foreground", "Payment received. Thank you."], pending: ["bg-warning-soft text-warning", "Your payment is still being confirmed. This page will show it once the provider confirms, usually within a few minutes."], failed: ["bg-danger-soft text-destructive", "The payment didn't go through, so your plan hasn't changed."] };
export default async function Page({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ payment?: string }> }) {
  const { slug } = await params, { payment } = await searchParams;
  await requireUser();
  const actor = await getActor(slug);
  if (!actor) notFound();
  const o = await orNotFound(billingOverview(actor));
  const use = await pageCtx(slug, async (c) => ({ ai: await aiUsage(c), members: await c.db.membership.count(), products: await c.db.product.count({ where: { archived: false } }) }));
  const prices = await Promise.all(PLAN_ORDER.map(async (plan) => { const p = await priceFor(plan, o.country); return { plan, ...p, providers: plan === "FREE" ? [] : availableProviders(p.currency) }; }));
  const s = o.subscription, limits = PLANS[o.plan].limits, paid = isPaidActive(s), notice = payment && Object.hasOwn(NOTICE, payment) ? NOTICE[payment] : null;
  const trial = s?.status === "TRIALING" && o.plan !== "FREE";
  return (
    <>
      <PageHeader title="Settings" /><SettingsTabs slug={slug} active="billing" />
      {notice && <p role="status" className={`mb-4 rounded-lg px-4 py-3 text-sm ${notice[0]}`}>{notice[1]}</p>}
      {o.isDemo && <p className="mb-4 rounded-lg bg-warning-soft px-4 py-3 text-sm text-warning">This is a demo workspace. It has every feature and can&apos;t be subscribed.</p>}
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Plan" value={PLANS[o.plan].name} hint={o.isDemo ? "Demo" : trial ? `Trial until ${fmtDate(s!.trialEndsAt)}` : s?.currentPeriodEnd ? `${s.providerSubscriptionId && !s.pendingPlan ? "Renews" : "Until"} ${fmtDate(s.currentPeriodEnd)}` : undefined} />
        <Stat label="AI messages this month" value={`${use.ai.used.toLocaleString("en")} of ${use.ai.limit.toLocaleString("en")}`} /><Stat label="Team members" value={`${use.members} of ${limits.members}`} /><Stat label="Products" value={limits.products === null ? String(use.products) : `${use.products} of ${limits.products}`} hint={limits.products === null ? "Unlimited" : undefined} />
      </div>
      <PlanPicker prices={prices} current={o.plan} paid={paid} autoRenews={!!s?.providerSubscriptionId} pending={s?.pendingPlan ?? null} endsOn={s?.currentPeriodEnd ? fmtDate(s.currentPeriodEnd) : null} disabled={o.isDemo} support={SUPPORT_EMAIL} />
      <Card className="mt-6"><CardHeader><CardTitle>Billing history</CardTitle></CardHeader>{!o.history.length ? <p className="p-5 text-sm text-muted-foreground">No payments yet.</p> : <div className="pt-2"><Table><THead><TR><TH>Date</TH><TH>Plan</TH><TH className="hidden sm:table-cell">Period</TH><TH className="hidden md:table-cell">Reference</TH><TH>Status</TH><TH num>Amount</TH></TR></THead><TBody>{o.history.map((h) => <TR key={h.id}><TD className="whitespace-nowrap">{fmtDate(h.paidAt ?? h.createdAt)}</TD><TD>{PLANS[h.plan].name}</TD><TD className="hidden whitespace-nowrap sm:table-cell">{h.periodEnd ? `${fmtDate(h.periodStart)} to ${fmtDate(h.periodEnd)}` : "—"}</TD><TD className="hidden text-xs break-all text-muted-foreground md:table-cell">{h.reference}</TD><TD><Badge variant={h.status === "PAID" ? "success" : "danger"}>{titleCase(h.status)}</Badge></TD><TD num>{money(h.amount, h.currency)}</TD></TR>)}</TBody></Table></div>}</Card>
    </>
  );
}
