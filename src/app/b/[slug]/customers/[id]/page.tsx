import type { Metadata } from "next";
import Link from "next/link";
import { MessageCircle } from "lucide-react";
import { Definition, DocStatus, Empty, PageHeader, Stat } from "@/components/bits";
import { customerFields } from "@/components/contact-fields";
import { ActionButton, FormDialog } from "@/components/form-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { fmtDate, isoDate, money } from "@/lib/format";
import { round2, sum } from "@/lib/money";
import { can } from "@/lib/permissions";
import { requirePermission } from "@/server/context";
import { notFound } from "@/server/errors";
import { orNotFound } from "@/server/page";
import { customerBalance, isOverdue } from "@/server/services/sales";
import { pageCtx } from "@/server/session";

export const metadata: Metadata = { title: "Customer" };
export default async function Page({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const d = await orNotFound(pageCtx(slug, async (c) => {
    requirePermission(c, "contacts.view");
    const cust = await c.db.customer.findUnique({ where: { id }, include: { invoices: { orderBy: { issueDate: "desc" }, take: 100 }, followUps: { where: { doneAt: null }, orderBy: { dueDate: "asc" } } } });
    if (!cust) throw notFound("Customer");
    return { cust, balance: await customerBalance(c, id), today: c.today, cur: c.business.currency, role: c.role };
  }));
  const { cust } = d, m = (n: { toString(): string }) => money(n, d.cur);
  const issued = cust.invoices.filter((i) => i.type !== "QUOTATION" && i.status !== "DRAFT" && i.status !== "VOID");
  const phone = cust.phone?.replace(/[^\d]/g, "");
  return (
    <>
      <PageHeader title={cust.name}>
        {phone && <Button asChild variant="outline"><a href={`https://wa.me/${phone}`} target="_blank" rel="noreferrer"><MessageCircle />WhatsApp</a></Button>}
        <FormDialog title="Edit customer" trigger="Edit" variant="outline" action="customer.update" hidden={{ id }} fields={customerFields(d.cur, { ...cust, creditLimit: cust.creditLimit?.toString() })} />
        <Button asChild><Link href={`/b/${slug}/sales/new?type=INVOICE&customer=${id}`}>New invoice</Link></Button>
      </PageHeader>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3"><Stat label="Owes you" value={m(d.balance)} hint={cust.creditLimit ? `limit ${m(cust.creditLimit)}` : undefined} /><Stat label="Bought so far" value={m(sum(issued.map((i) => round2(i.total.times(i.exchangeRate)))))} hint={`${issued.length} purchases`} /><Stat label="Last purchase" value={issued[0] ? fmtDate(issued[0].issueDate) : "None yet"} /></div>
      <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_20rem]">
        <Card className="min-w-0"><CardHeader><CardTitle>History</CardTitle></CardHeader>{!cust.invoices.length ? <Empty title="No sales yet" /> : <div className="pt-2"><Table><THead><TR><TH>Number</TH><TH>Date</TH><TH>Status</TH><TH num>Total</TH></TR></THead><TBody>{cust.invoices.map((i) => <TR key={i.id}><TD><Link className="font-medium hover:underline" href={`/b/${slug}/sales/${i.id}`}>{i.number}</Link></TD><TD className="whitespace-nowrap">{fmtDate(i.issueDate)}</TD><TD><DocStatus status={i.status} type={i.type} overdue={isOverdue(i, d.today)} /></TD><TD num>{money(i.total, i.currency)}</TD></TR>)}</TBody></Table></div>}</Card>
        <div className="space-y-4">
          <Card><CardHeader><CardTitle>Follow-ups</CardTitle><FormDialog title="Schedule follow-up" trigger="Add" variant="outline" size="sm" action="followUp.create" hidden={{ customerId: id }} fields={[{ name: "dueDate", label: "Remind me on", type: "date", required: true, defaultValue: isoDate(d.today) }, { name: "note", label: "What about?", type: "textarea", required: true }]} /></CardHeader><CardContent>{!cust.followUps.length ? <p className="text-sm text-muted-foreground">None scheduled.</p> : <ul className="space-y-3">{cust.followUps.map((f) => <li key={f.id} className="flex items-start justify-between gap-2 text-sm"><span>{f.note}<span className={`block text-xs ${f.dueDate < d.today ? "text-destructive" : "text-muted-foreground"}`}>{fmtDate(f.dueDate)}</span></span><ActionButton action="followUp.complete" input={{ id: f.id }} trigger="Done" /></li>)}</ul>}</CardContent></Card>
          <Card><CardContent><Definition items={[["Phone", cust.phone], ["Email", cust.email], ["Address", cust.address]]} />{cust.notes && <p className="mt-4 border-t pt-4 text-sm whitespace-pre-wrap text-muted-foreground">{cust.notes}</p>}</CardContent></Card>
          {can(d.role, "records.delete") && !cust.archived && <ActionButton action="customer.archive" input={{ id }} trigger="Remove customer" variant="ghost" confirm={`${cust.name} will be hidden from your lists. Their past sales are kept.`} confirmLabel="Remove" />}
        </div>
      </div>
    </>
  );
}
