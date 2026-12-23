import { AdminForm } from "@/components/admin-form";
import { Definition, Empty, PageHeader } from "@/components/bits";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { countryName, CURRENCIES } from "@/lib/countries";
import { addDays } from "@/lib/dates";
import { fmtDate, fmtDateTime, isoDate, money, titleCase } from "@/lib/format";
import { PLANS } from "@/lib/permissions";
import { effectivePlan } from "@/server/billing/plan";
import { priceFor } from "@/server/billing/service";
import { orNotFound } from "@/server/page";
import { adminBusiness } from "@/server/services/admin";
import { requireAdmin } from "@/server/session";
const plans = (["STARTER", "PROFESSIONAL", "BUSINESS"] as const).map((p) => ({ value: p, label: PLANS[p].name }));
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params, b = await orNotFound(adminBusiness(id)), s = b.subscription, price = await priceFor("PROFESSIONAL", b.country), hidden = { businessId: id };
  return (
    <>
      <PageHeader title={b.name} description="Only subscription details are shown. The business's books are private.">{!b.isDemo && <>
        <AdminForm action="payment" title="Record a payment received" description="Adds one month of the plan, as if it had been paid online." trigger="Record payment" variant="default" hidden={hidden} fields={[{ name: "plan", label: "Plan", options: plans, value: "PROFESSIONAL" }, { name: "amount", label: "Amount received", type: "number", step: "0.01", value: String(price.amount) }, { name: "currency", label: "Currency", options: CURRENCIES.map((c) => ({ value: c, label: c })), value: price.currency }, { name: "note", label: "How it was paid, with the reference" }]} submit="Record payment" />
        <AdminForm action="grant" title="Give a plan for free" trigger="Give plan" hidden={hidden} fields={[{ name: "plan", label: "Plan", options: plans }, { name: "until", label: "Until", type: "date", value: isoDate(addDays(new Date(), 30)) }, { name: "reason", label: "Reason" }]} submit="Give plan" />
        <AdminForm action="trial" title="Extend trial" trigger="Extend trial" hidden={hidden} fields={[{ name: "days", label: "Extra days", type: "number", value: "14" }, { name: "reason", label: "Reason" }]} submit="Extend trial" />
        {effectivePlan(s) !== "FREE" && <AdminForm action="end" title="End plan now?" description="The business moves to the Free plan immediately. Its records are kept. Refunds are handled with the payment provider." trigger="End plan" variant="ghost" hidden={hidden} fields={[{ name: "reason", label: "Reason" }]} submit="End plan now" />}</>}</PageHeader>
      <div className="grid gap-4 lg:grid-cols-[20rem_1fr]">
        <Card className="h-fit"><CardContent><Definition items={[["Plan", PLANS[effectivePlan(s)].name], ["Status", titleCase(s?.status ?? "ACTIVE")], ["Trial ends", fmtDate(s?.trialEndsAt)], ["Paid until", fmtDate(s?.currentPeriodEnd)], ["Changes to", s?.pendingPlan ? PLANS[s.pendingPlan].name : null], ["Paid with", s?.provider ? titleCase(s.provider) : null], ["Country", countryName(b.country)], ["Joined", fmtDate(b.createdAt)], ["Owners", b.memberships.map((m) => `${m.user.name} (${m.user.email})`).join(", ")]]} /></CardContent></Card>
        <div className="min-w-0 space-y-4">
          <Card><CardHeader><CardTitle>Payments</CardTitle></CardHeader>{!b.billing.length ? <Empty title="No payments" /> : <Table><THead><TR><TH>Started</TH><TH>Plan</TH><TH>Provider</TH><TH>Status</TH><TH num>Amount</TH></TR></THead><TBody>{b.billing.map((p) => <TR key={p.id}><TD>{fmtDate(p.createdAt)}<span className="block text-xs text-muted-foreground">{p.reference}{p.note && `: ${p.note}`}</span></TD><TD>{PLANS[p.plan].name}</TD><TD>{titleCase(p.provider)}</TD><TD>{titleCase(p.status)}</TD><TD num>{money(p.amount, p.currency)}</TD></TR>)}</TBody></Table>}</Card>
          <Card><CardHeader><CardTitle>Subscription changes</CardTitle></CardHeader>{!b.log.length ? <Empty title="No changes" /> : <Table><THead><TR><TH>When</TH><TH>Who</TH><TH>What</TH></TR></THead><TBody>{b.log.map((l) => <TR key={l.id}><TD className="whitespace-nowrap">{fmtDateTime(l.createdAt)}</TD><TD>{l.actorName}</TD><TD>{titleCase(l.action.replace("subscription.", ""))}<span className="block text-xs text-muted-foreground">{l.details && typeof l.details === "object" ? Object.entries(l.details).map(([k, v]) => `${k}: ${v}`).join(", ") : ""}</span></TD></TR>)}</TBody></Table>}</Card>
        </div>
      </div>
    </>
  );
}
