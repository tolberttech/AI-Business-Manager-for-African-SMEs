import Link from "next/link";
import { Empty, FilterBar, PageHeader, Pager } from "@/components/bits";
import { Card } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { countryName } from "@/lib/countries";
import { fmtDate, titleCase } from "@/lib/format";
import { PLANS } from "@/lib/permissions";
import { effectivePlan } from "@/server/billing/plan";
import { adminBusinesses } from "@/server/services/admin";
import { requireAdmin } from "@/server/session";
export default async function Page({ searchParams }: { searchParams: Promise<{ q?: string; page?: string }> }) {
  await requireAdmin();
  const sp = await searchParams, page = Math.max(1, Math.trunc(Number(sp.page)) || 1), { rows, pages } = await adminBusinesses(sp.q?.trim(), page);
  return <><PageHeader title="Businesses" /><FilterBar q={sp.q} placeholder="Business name or member email" /><Card>{!rows.length ? <Empty title="No businesses found" /> : <Table><THead><TR><TH>Business</TH><TH>Country</TH><TH>Plan</TH><TH>Until</TH><TH num>Members</TH><TH num>Joined</TH></TR></THead><TBody>{rows.map((b) => <TR key={b.id}><TD><Link className="font-medium hover:underline" href={`/admin/businesses/${b.id}`}>{b.name}</Link></TD><TD>{countryName(b.country)}</TD><TD>{PLANS[effectivePlan(b.subscription)].name}{b.subscription && b.subscription.status !== "ACTIVE" && ` (${titleCase(b.subscription.status).toLowerCase()})`}</TD><TD>{fmtDate(b.subscription?.trialEndsAt ?? b.subscription?.currentPeriodEnd)}</TD><TD num>{b._count.memberships}</TD><TD num>{fmtDate(b.createdAt)}</TD></TR>)}</TBody></Table>}<Pager page={page} pages={pages} params={{ q: sp.q }} /></Card></>;
}
