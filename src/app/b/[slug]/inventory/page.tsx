import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { Empty, FilterBar, PageHeader, Stat, UpgradeWall } from "@/components/bits";
import { FormDialog } from "@/components/form-dialog";
import { StockTabs } from "@/components/section-tabs";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { money, qty } from "@/lib/format";
import { can, hasFeature } from "@/lib/permissions";
import { supplierOpts } from "@/server/options";
import { orNotFound } from "@/server/page";
import { inventorySummary, listProducts } from "@/server/services/inventory";
import { pageCtx } from "@/server/session";

export const metadata: Metadata = { title: "Inventory" };
export default async function Page({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ q?: string; low?: string }> }) {
  const { slug } = await params, { q, low } = await searchParams;
  const d = await orNotFound(pageCtx(slug, async (c) => ({ rows: await listProducts(c, q), s: await inventorySummary(c), sup: await supplierOpts(c), cur: c.business.currency, role: c.role, plan: c.plan })));
  const manage = can(d.role, "inventory.manage") && hasFeature(d.plan, "inventory"), costs = can(d.role, "finance.view");
  const isLow = (p: (typeof d.rows)[number]) => !p.isService && p.reorderLevel.gt(0) && p.quantity.lte(p.reorderLevel);
  const rows = low ? d.rows.filter(isLow) : d.rows;
  if (!hasFeature(d.plan, "inventory") && !d.s.products && !d.rows.length) return <><PageHeader title="Inventory" /><UpgradeWall feature="inventory" slug={slug} canBill={can(d.role, "billing.manage")} /></>;
  return (
    <>
      <PageHeader title="Inventory">{manage && <FormDialog title="Add product or service" trigger={<><Plus />Add product</>} action="product.create" fields={[
        { name: "name", label: "Name", required: true }, { name: "salePrice", label: `Selling price (${d.cur})`, type: "money", required: true, half: true }, { name: "unit", label: "Sold by", half: true, defaultValue: "unit", placeholder: "bag, kg, bottle" },
        { name: "isService", label: "This is a service", type: "checkbox", hint: "Services have no stock." },
        { name: "costPrice", label: `Cost each (${d.cur})`, type: "money", half: true, when: { field: "isService", in: ["", "false"] } }, { name: "openingQuantity", label: "In stock now", type: "number", half: true, when: { field: "isService", in: ["", "false"] } },
        { name: "reorderLevel", label: "Warn me at", type: "number", half: true, hint: "Low-stock level", when: { field: "isService", in: ["", "false"] } }, { name: "sku", label: "SKU or code", half: true }, { name: "category", label: "Category", half: true }, { name: "supplierId", label: "Supplier", type: "select", half: true, options: d.sup },
      ]} />}</PageHeader>
      <StockTabs slug={slug} active="" />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">{costs && <><Stat label="Stock value at cost" value={money(d.s.value, d.cur)} /><Stat label="Value at selling price" value={money(d.s.retailValue, d.cur)} /></>}<Stat label="Low stock" value={String(d.s.lowStock.length)} hint="at or below the warning level" href={`/b/${slug}/inventory?low=1`} /><Stat label="Out of stock" value={String(d.s.outOfStock)} hint={`of ${d.s.products} products`} /></div>
      <FilterBar q={q} placeholder="Name, SKU or category" selects={[{ name: "low", label: "All stock levels", value: low, options: [{ value: "1", label: "Low stock only" }] }]} />
      <Card>{!rows.length ? <Empty title={low ? "Nothing is running low" : q ? "No products match" : "No products yet"}>{!low && !q && "Add what you sell to track stock and see which products make money."}</Empty> : (
        <Table><THead><TR><TH>Product</TH><TH className="hidden md:table-cell">Category</TH><TH num>In stock</TH>{costs && <TH num className="hidden sm:table-cell">Cost</TH>}<TH num>Price</TH></TR></THead><TBody>{rows.map((p) => (
          <TR key={p.id}><TD><Link href={`/b/${slug}/inventory/${p.id}`} className="font-medium hover:underline">{p.name}</Link>{p.sku && <span className="block text-xs text-muted-foreground">{p.sku}</span>}</TD><TD className="hidden md:table-cell">{p.category ?? "—"}</TD>
            <TD num>{p.isService ? <Badge variant="outline">Service</Badge> : <span className="inline-flex flex-wrap items-center justify-end gap-2">{p.quantity.isZero() ? <Badge variant="danger">Out</Badge> : isLow(p) && <Badge variant="warning">Low</Badge>}{qty(p.quantity)} {p.unit}</span>}</TD>
            {costs && <TD num className="hidden sm:table-cell">{p.isService ? "—" : money(p.costPrice, d.cur)}</TD>}<TD num>{money(p.salePrice, d.cur)}</TD></TR>
        ))}</TBody></Table>)}</Card>
    </>
  );
}
