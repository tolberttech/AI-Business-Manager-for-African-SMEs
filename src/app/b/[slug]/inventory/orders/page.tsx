import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { Empty, PageHeader, UpgradeWall } from "@/components/bits";
import { POStatus } from "@/components/po-status";
import { StockTabs } from "@/components/section-tabs";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { fmtDate, money } from "@/lib/format";
import { can, hasFeature } from "@/lib/permissions";
import { requirePermission } from "@/server/context";
import { orNotFound } from "@/server/page";
import { pageCtx } from "@/server/session";

export const metadata: Metadata = { title: "Purchase orders" };
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const d = await orNotFound(pageCtx(slug, async (c) => { requirePermission(c, "inventory.view", "finance.view"); return { rows: await c.db.purchaseOrder.findMany({ include: { supplier: true }, orderBy: { createdAt: "desc" }, take: 200 }), role: c.role, plan: c.plan }; }));
  const ok = hasFeature(d.plan, "purchasing");
  return (
    <>
      <PageHeader title="Purchase orders">{ok && can(d.role, "inventory.manage") && <Button asChild><Link href={`/b/${slug}/inventory/orders/new`}><Plus />New order</Link></Button>}</PageHeader>
      <StockTabs slug={slug} active="orders" />
      {!ok && !d.rows.length ? <UpgradeWall feature="purchasing" slug={slug} canBill={can(d.role, "billing.manage")} /> : <Card>{!d.rows.length ? <Empty title="No purchase orders yet">Create an order for a supplier. When the goods arrive, receiving it updates your stock and records the bill.</Empty> : <Table><THead><TR><TH>Number</TH><TH>Supplier</TH><TH className="hidden sm:table-cell">Ordered</TH><TH className="hidden sm:table-cell">Expected</TH><TH>Status</TH><TH num>Total</TH></TR></THead><TBody>{d.rows.map((o) => <TR key={o.id}><TD><Link className="font-medium hover:underline" href={`/b/${slug}/inventory/orders/${o.id}`}>{o.number}</Link></TD><TD>{o.supplier.name}</TD><TD className="hidden whitespace-nowrap sm:table-cell">{fmtDate(o.orderDate)}</TD><TD className="hidden whitespace-nowrap sm:table-cell">{fmtDate(o.expectedDate)}</TD><TD><POStatus status={o.status} /></TD><TD num>{money(o.total, o.currency)}</TD></TR>)}</TBody></Table>}</Card>}
    </>
  );
}
