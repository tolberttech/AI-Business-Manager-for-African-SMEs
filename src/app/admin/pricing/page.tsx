import { AdminForm } from "@/components/admin-form";
import { PageHeader } from "@/components/bits";
import { Card } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { COUNTRIES, countryName, CURRENCIES } from "@/lib/countries";
import { money } from "@/lib/format";
import { PLANS } from "@/lib/permissions";
import { availableProviders } from "@/server/billing/service";
import { adminPrices } from "@/server/services/admin";
import { requireAdmin } from "@/server/session";
const PAID = ["STARTER", "PROFESSIONAL", "BUSINESS"] as const;
export default async function Page() {
  await requireAdmin();
  const rows = await adminPrices();
  const fields = [{ name: "country", label: "Country", options: [{ value: "*", label: "Every other country" }, ...COUNTRIES.map((c) => ({ value: c.code, label: c.name }))] }, { name: "plan", label: "Plan", options: PAID.map((p) => ({ value: p, label: PLANS[p].name })) }, { name: "currency", label: "Currency", options: CURRENCIES.map((c) => ({ value: c, label: c })), value: "USD" }, { name: "amount", label: "Price a month", type: "number", step: "0.01" }];
  return (
    <>
      <PageHeader title="Prices" description="A country's own price is used first, then the price for every other country, then the standard price. Changes apply to new purchases and manual renewals. Stripe subscriptions already running keep their price."><AdminForm action="price" title="Set a price" trigger="Set price" variant="default" fields={fields} /></PageHeader>
      <Card><Table><THead><TR><TH>Country</TH><TH>Plan</TH><TH>Can be paid with</TH><TH num>Price a month</TH><TH /></TR></THead><TBody>
        {rows.map((r) => <TR key={r.id}><TD>{r.country === "*" ? "Every other country" : countryName(r.country)}</TD><TD>{PLANS[r.plan].name}</TD><TD>{availableProviders(r.currency).map((p) => p.label.split(":")[0]).join(", ") || <span className="text-destructive">Nothing set up for {r.currency}</span>}</TD><TD num>{money(r.amount, r.currency)}</TD><TD num><AdminForm action="price.delete" title="Remove this price?" description="The next matching price will be used instead." trigger="Remove" variant="ghost" fields={[]} hidden={{ id: r.id }} submit="Remove price" /></TD></TR>)}
        {PAID.map((p) => <TR key={p}><TD className="text-muted-foreground">Standard</TD><TD>{PLANS[p].name}</TD><TD>{availableProviders("USD").map((x) => x.label.split(":")[0]).join(", ") || <span className="text-destructive">No payment provider is set up</span>}</TD><TD num>{money(PLANS[p].usd, "USD")}</TD><TD /></TR>)}
      </TBody></Table></Card>
    </>
  );
}
