import type { Metadata } from "next";
import Link from "next/link";
import { Definition, Empty, PageHeader, Stat } from "@/components/bits";
import { supplierFields } from "@/components/contact-fields";
import { ActionButton, FormDialog } from "@/components/form-dialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { fmtDate, money } from "@/lib/format";
import { round2, sum } from "@/lib/money";
import { can } from "@/lib/permissions";
import { requirePermission } from "@/server/context";
import { notFound } from "@/server/errors";
import { orNotFound } from "@/server/page";
import { pageCtx } from "@/server/session";

export const metadata: Metadata = { title: "Supplier" };
export default async function Page({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const d = await orNotFound(pageCtx(slug, async (c) => {
    requirePermission(c, "contacts.view");
    const s = await c.db.supplier.findUnique({ where: { id }, include: { bills: { where: { voidedAt: null }, orderBy: { billDate: "desc" }, take: 200 }, products: { where: { archived: false } } } });
    if (!s) throw notFound("Supplier");
    return { s, cur: c.business.currency, role: c.role };
  }));
  const { s } = d, m = (n: { toString(): string }) => money(n, d.cur);
  return (
    <>
      <PageHeader title={s.name}><FormDialog title="Edit supplier" trigger="Edit" variant="outline" action="supplier.update" hidden={{ id }} fields={supplierFields(d.cur, s)} /></PageHeader>
      <div className="grid grid-cols-2 gap-3 sm:max-w-xl"><Stat label="You owe" value={m(sum(s.bills.map((b) => round2(b.total.minus(b.amountPaid).times(b.exchangeRate)))))} /><Stat label="Bought so far" value={m(sum(s.bills.map((b) => round2(b.total.times(b.exchangeRate)))))} /></div>
      <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_20rem]">
        <Card className="min-w-0"><CardHeader><CardTitle>Purchases</CardTitle></CardHeader>{!s.bills.length ? <Empty title="Nothing bought yet" /> : <div className="pt-2"><Table><THead><TR><TH>Bill</TH><TH>Date</TH><TH num>Total</TH><TH num>Left to pay</TH></TR></THead><TBody>{s.bills.map((b) => <TR key={b.id}><TD><span className="font-medium">{b.description}</span><span className="block text-xs text-muted-foreground">{b.number}</span></TD><TD className="whitespace-nowrap">{fmtDate(b.billDate)}</TD><TD num>{money(b.total, b.currency)}</TD><TD num>{money(b.total.minus(b.amountPaid), b.currency)}</TD></TR>)}</TBody></Table></div>}</Card>
        <div className="space-y-4"><Card><CardContent><Definition items={[["Phone", s.phone], ["Email", s.email], ["Address", s.address]]} />{s.notes && <p className="mt-4 border-t pt-4 text-sm whitespace-pre-wrap text-muted-foreground">{s.notes}</p>}</CardContent></Card>
          {s.products.length > 0 && <Card><CardHeader><CardTitle>Supplies</CardTitle></CardHeader><CardContent><ul className="space-y-1.5 text-sm">{s.products.map((p) => <li key={p.id}><Link className="hover:underline" href={`/b/${slug}/inventory/${p.id}`}>{p.name}</Link></li>)}</ul></CardContent></Card>}
          {can(d.role, "records.delete") && !s.archived && <ActionButton action="supplier.archive" input={{ id }} trigger="Remove supplier" variant="ghost" confirm={`${s.name} will be hidden from your lists. Past purchases are kept.`} confirmLabel="Remove" />}</div>
      </div>
    </>
  );
}
