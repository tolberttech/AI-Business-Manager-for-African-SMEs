import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { DocStatus, Empty, FilterBar, PageHeader, Pager, Tabs } from "@/components/bits";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { fmtDate, money } from "@/lib/format";
import { isOverdue, listInvoices } from "@/server/services/sales";
import { pageCtx } from "@/server/session";

export const metadata: Metadata = { title: "Sales" };
type SP = { type?: string; status?: string; q?: string; page?: string };
const TYPES = { INVOICE: "Invoices", SALE: "Direct sales", QUOTATION: "Quotations" } as const;
const STATUSES = ["OPEN", "OVERDUE", "DRAFT", "PAID", "PARTIAL", "VOID"];

export default async function Page({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<SP> }) {
  const { slug } = await params, sp = await searchParams;
  const type = sp.type && sp.type in TYPES ? (sp.type as keyof typeof TYPES) : undefined;
  const status = STATUSES.includes(sp.status ?? "") ? sp.status : undefined;
  const page = Math.max(1, Math.trunc(Number(sp.page)) || 1);
  const { r, today } = await pageCtx(slug, async (c) => ({ r: await listInvoices(c, { type, status, q: sp.q, page }), today: c.today }));
  const b = `/b/${slug}/sales`;
  return (
    <>
      <PageHeader title="Sales">
        <Button asChild variant="outline"><Link href={`${b}/new?type=QUOTATION`}>Quotation</Link></Button>
        <Button asChild variant="outline"><Link href={`${b}/new?type=INVOICE`}>Invoice</Link></Button>
        <Button asChild><Link href={`${b}/new?type=SALE`}><Plus />Record sale</Link></Button>
      </PageHeader>
      <Tabs active={type ?? "ALL"} items={[{ key: "ALL", label: "All", href: b }, ...Object.entries(TYPES).map(([k, l]) => ({ key: k, label: l, href: `${b}?type=${k}` }))]} />
      <FilterBar q={sp.q} placeholder="Number or customer" keep={{ type }} selects={[{ name: "status", label: "Any status", value: status, options: [["OPEN", "Unpaid"], ["OVERDUE", "Overdue"], ["PARTIAL", "Part paid"], ["PAID", "Paid"], ["DRAFT", "Draft"], ["VOID", "Void"]].map(([value, label]) => ({ value: value!, label: label! })) }]} />
      <Card>
        {!r.rows.length ? <Empty title={sp.q || status ? "Nothing matches these filters" : "No sales yet"}>{sp.q || status ? "Try a different search." : "Record a sale when a customer pays on the spot, or send an invoice when they will pay later."}</Empty> : (
          <Table>
            <THead><TR><TH>Number</TH><TH>Customer</TH><TH className="hidden sm:table-cell">Date</TH><TH className="hidden md:table-cell">Due</TH><TH>Status</TH><TH num>Total</TH></TR></THead>
            <TBody>{r.rows.map((i) => (
              <TR key={i.id}>
                <TD className="font-medium whitespace-nowrap"><Link className="hover:underline" href={`${b}/${i.id}`}>{i.number}</Link></TD>
                <TD>{i.customer?.name ?? <span className="text-muted-foreground">Walk-in customer</span>}</TD>
                <TD className="hidden whitespace-nowrap sm:table-cell">{fmtDate(i.issueDate)}</TD>
                <TD className="hidden whitespace-nowrap md:table-cell">{fmtDate(i.dueDate)}</TD>
                <TD><DocStatus status={i.status} type={i.type} overdue={isOverdue(i, today)} /></TD>
                <TD num>{money(i.total, i.currency)}</TD>
              </TR>
            ))}</TBody>
          </Table>
        )}
        <Pager page={page} pages={r.pages} params={{ type, status, q: sp.q }} />
      </Card>
    </>
  );
}
