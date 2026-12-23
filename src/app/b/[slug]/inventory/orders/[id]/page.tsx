import type { Metadata } from "next";
import Link from "next/link";
import { Definition, PageHeader } from "@/components/bits";
import { ActionButton } from "@/components/form-dialog";
import { POStatus } from "@/components/po-status";
import { ReceiveOrder } from "@/components/receive-order";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { fmtDate, isoDate, money, qty } from "@/lib/format";
import { round2 } from "@/lib/money";
import { can, hasFeature } from "@/lib/permissions";
import { requirePermission } from "@/server/context";
import { notFound } from "@/server/errors";
import { orNotFound } from "@/server/page";
import { pageCtx } from "@/server/session";

export const metadata: Metadata = { title: "Purchase order" };
export default async function Page({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const { o, today, role, plan } = await orNotFound(pageCtx(slug, async (c) => {
    requirePermission(c, "inventory.view", "finance.view");
    const o = await c.db.purchaseOrder.findUnique({ where: { id }, include: { supplier: true, bills: true, items: { include: { product: true }, orderBy: { position: "asc" } } } });
    if (!o) throw notFound("Purchase order");
    return { o, today: isoDate(c.today), role: c.role, plan: c.plan };
  }));
  const open = o.status === "ORDERED" || o.status === "PARTIAL";
  return (
    <>
      <PageHeader title={<span className="flex items-center gap-3">{o.number}<POStatus status={o.status} /></span>} description={`Order to ${o.supplier.name}`}>
        {open && can(role, "inventory.manage") && hasFeature(plan, "purchasing") && <ReceiveOrder orderId={id} today={today} items={o.items.filter((i) => i.received.lt(i.quantity)).map((i) => ({ id: i.id, name: i.product.name, unit: i.product.unit, left: i.quantity.minus(i.received).toString() }))} />}
        {o.status === "ORDERED" && can(role, "inventory.manage") && can(role, "records.delete") && <ActionButton action="po.cancel" input={{ id }} trigger="Cancel order" size="default" confirm={`${o.number} will be cancelled. Nothing has been received, so stock doesn't change.`} confirmLabel="Cancel order" />}
      </PageHeader>
      <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
        <Card className="min-w-0"><Table><THead><TR><TH>Product</TH><TH num>Ordered</TH><TH num>Received</TH><TH num className="hidden sm:table-cell">Cost each</TH><TH num>Amount</TH></TR></THead><TBody>{o.items.map((i) => <TR key={i.id}><TD><Link className="hover:underline" href={`/b/${slug}/inventory/${i.productId}`}>{i.product.name}</Link></TD><TD num>{qty(i.quantity)}</TD><TD num>{qty(i.received)}</TD><TD num className="hidden sm:table-cell">{money(i.unitCost, o.currency)}</TD><TD num>{money(round2(i.quantity.times(i.unitCost)), o.currency)}</TD></TR>)}</TBody></Table><p className="flex justify-between border-t p-4 font-semibold tabular-nums"><span>Total</span>{money(o.total, o.currency)}</p></Card>
        <Card className="h-fit"><CardContent><Definition items={[["Supplier", <Link key="s" className="text-primary hover:underline" href={`/b/${slug}/suppliers/${o.supplierId}`}>{o.supplier.name}</Link>], ["Ordered", fmtDate(o.orderDate)], ["Expected", fmtDate(o.expectedDate)], ["Bills", o.bills.length ? <Link key="b" className="text-primary hover:underline" href={`/b/${slug}/money/bills`}>{o.bills.map((b) => b.number).join(", ")}</Link> : null]]} />{o.notes && <p className="mt-4 border-t pt-4 text-sm text-muted-foreground">{o.notes}</p>}</CardContent></Card>
      </div>
    </>
  );
}
