import type { Metadata } from "next";
import { Definition, Empty, PageHeader, Stat } from "@/components/bits";
import { ActionButton, FormDialog } from "@/components/form-dialog";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { fmtDate, isoDate, money, qty, titleCase } from "@/lib/format";
import { can, hasFeature } from "@/lib/permissions";
import { requirePermission } from "@/server/context";
import { notFound } from "@/server/errors";
import { accountOpts, supplierOpts } from "@/server/options";
import { orNotFound } from "@/server/page";
import { pageCtx } from "@/server/session";

export const metadata: Metadata = { title: "Product" };
export default async function Page({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const d = await orNotFound(pageCtx(slug, async (c) => {
    requirePermission(c, "inventory.view");
    const p = await c.db.product.findUnique({ where: { id }, include: { supplier: true, movements: { orderBy: [{ date: "desc" }, { createdAt: "desc" }], take: 50 } } });
    if (!p) throw notFound("Product");
    return { p, sup: await supplierOpts(c), acc: await accountOpts(c), today: isoDate(c.today), cur: c.business.currency, role: c.role, plan: c.plan };
  }));
  const { p } = d, m = (n: { toString(): string }) => money(n, d.cur);
  const manage = can(d.role, "inventory.manage") && hasFeature(d.plan, "inventory") && !p.archived, costs = can(d.role, "finance.view");
  const margin = p.salePrice.minus(p.costPrice);
  return (
    <>
      <PageHeader title={p.name} description={p.isService ? "Service" : p.sku ?? undefined}>{manage && <>
        <FormDialog title="Edit product" trigger="Edit" variant="outline" action="product.update" hidden={{ id }} fields={[{ name: "name", label: "Name", required: true, defaultValue: p.name }, { name: "salePrice", label: `Selling price (${d.cur})`, type: "money", required: true, half: true, defaultValue: p.salePrice.toFixed(2) }, { name: "unit", label: "Sold by", half: true, defaultValue: p.unit }, ...(p.isService ? [] : [{ name: "reorderLevel", label: "Warn me at", type: "number" as const, half: true, defaultValue: p.reorderLevel.toString() }]), { name: "sku", label: "SKU or code", half: true, defaultValue: p.sku }, { name: "category", label: "Category", half: true, defaultValue: p.category }, { name: "supplierId", label: "Supplier", type: "select", half: true, options: d.sup, defaultValue: p.supplierId }]} />
        {!p.isService && <><FormDialog title="Correct stock count" description={`The system says ${qty(p.quantity)} ${p.unit}. A difference is recorded as a stock loss or gain.`} trigger="Correct count" variant="outline" action="stock.adjust" hidden={{ productId: id }} fields={[{ name: "countedQuantity", label: "Counted on the shelf", type: "number", required: true, defaultValue: p.quantity.toString() }, { name: "note", label: "Reason", required: true, placeholder: "Damaged, stolen, miscounted" }]} />
        <FormDialog title="Receive stock" trigger="Receive stock" action="stock.receive" hidden={{ productId: id }} fields={[{ name: "quantity", label: "Quantity", type: "number", required: true, half: true }, { name: "unitCost", label: `Cost each (${d.cur})`, type: "money", required: true, half: true, defaultValue: p.costPrice.toFixed(2) }, { name: "date", label: "Date", type: "date", required: true, half: true, defaultValue: d.today }, { name: "supplierId", label: "Supplier", type: "select", half: true, options: d.sup, defaultValue: p.supplierId }, { name: "payment", label: "Payment", type: "select", required: true, options: [{ value: "PAID", label: "Paid now" }, { value: "OWED", label: "Pay the supplier later" }, { value: "NONE", label: "No payment, e.g. a gift or a return" }] }, { name: "accountId", label: "Paid from", type: "select", required: true, options: d.acc, when: { field: "payment", in: ["PAID"] } }]} /></>}
      </>}</PageHeader>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {!p.isService && <Stat label="In stock" value={`${qty(p.quantity)} ${p.unit}`} hint={p.reorderLevel.gt(0) ? `warns at ${qty(p.reorderLevel)}` : undefined} />}
        <Stat label="Selling price" value={m(p.salePrice)} />
        {costs && !p.isService && <><Stat label="Average cost" value={m(p.costPrice)} /><Stat label="Profit each" value={m(margin)} tone={margin.isNegative() ? "danger" : undefined} hint={p.salePrice.gt(0) ? `${margin.div(p.salePrice).times(100).toDecimalPlaces(1)}% margin` : undefined} /></>}
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_20rem]">
        <Card className="min-w-0"><CardHeader><CardTitle>Stock history</CardTitle></CardHeader>{!p.movements.length ? <Empty title={p.isService ? "Services have no stock" : "No stock movements yet"} /> : <div className="pt-2"><Table><THead><TR><TH>Date</TH><TH>What happened</TH><TH num>Change</TH><TH num>Balance</TH></TR></THead><TBody>{p.movements.map((x) => <TR key={x.id}><TD className="whitespace-nowrap">{fmtDate(x.date)}</TD><TD>{titleCase(x.type)}{(x.reference || x.note) && <span className="block text-xs text-muted-foreground">{[x.reference, x.note].filter(Boolean).join(" · ")}</span>}</TD><TD num>{x.quantity.isPositive() ? "+" : ""}{qty(x.quantity)}</TD><TD num>{qty(x.balanceAfter)}</TD></TR>)}</TBody></Table></div>}</Card>
        <div className="space-y-4"><Card><CardContent><Definition items={[["Category", p.category], ["Supplier", p.supplier?.name], ["Added", fmtDate(p.createdAt)], ...(p.archived ? [["Status", <Badge key="a" variant="outline">Removed</Badge>] as [string, React.ReactNode]] : [])]} /></CardContent></Card>
          {manage && can(d.role, "records.delete") && <ActionButton action="product.archive" input={{ id }} trigger="Remove product" variant="ghost" confirm={`${p.name} will be hidden from your lists. Past sales are kept.`} confirmLabel="Remove" />}</div>
      </div>
    </>
  );
}
