import type { Metadata } from "next";
import Link from "next/link";
import { Empty, PageHeader } from "@/components/bits";
import { StockTabs } from "@/components/section-tabs";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { money, qty } from "@/lib/format";
import { can } from "@/lib/permissions";
import { orNotFound } from "@/server/page";
import { stockMovementAnalysis, type Speed } from "@/server/services/inventory";
import { pageCtx } from "@/server/session";

export const metadata: Metadata = { title: "Fast and slow products" };
const SPEED: Record<Speed, [string, BadgeVariant]> = { FAST: ["Fast", "success"], NORMAL: ["Steady", "neutral"], SLOW: ["Slow", "warning"], NOT_SELLING: ["Not selling", "danger"], NEW: ["New", "outline"] };
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const d = await orNotFound(pageCtx(slug, async (c) => ({ rows: await stockMovementAnalysis(c), cur: c.business.currency, costs: can(c.role, "finance.view") })));
  return (
    <>
      <PageHeader title="Fast and slow products" description="Based on sales in the last 90 days. Fast means your stock lasts under 30 days at this pace; slow means over 120." />
      <StockTabs slug={slug} active="analysis" />
      <Card>{!d.rows.length ? <Empty title="No products yet" /> : <Table><THead><TR><TH>Product</TH><TH>Pace</TH><TH num>Sold</TH><TH num>In stock</TH><TH num>Lasts</TH>{d.costs && <TH num className="hidden sm:table-cell">Money tied up</TH>}</TR></THead><TBody>{d.rows.map((r) => <TR key={r.id}><TD><Link className="font-medium hover:underline" href={`/b/${slug}/inventory/${r.id}`}>{r.name}</Link></TD><TD><Badge variant={SPEED[r.speed][1]}>{SPEED[r.speed][0]}</Badge></TD><TD num>{qty(r.unitsSold)}</TD><TD num>{qty(r.quantity)}</TD><TD num>{r.daysLeft === null ? "—" : `${r.daysLeft} days`}</TD>{d.costs && <TD num className="hidden sm:table-cell">{money(r.value, d.cur)}</TD>}</TR>)}</TBody></Table>}</Card>
    </>
  );
}
