import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { Empty, FilterBar, PageHeader } from "@/components/bits";
import { FormDialog } from "@/components/form-dialog";
import { customerFields } from "@/components/contact-fields";
import { Card } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { money } from "@/lib/format";
import { orNotFound } from "@/server/page";
import { listCustomers } from "@/server/services/crm";
import { pageCtx } from "@/server/session";

export const metadata: Metadata = { title: "Customers" };
export default async function Page({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ q?: string }> }) {
  const { slug } = await params, { q } = await searchParams;
  const d = await orNotFound(pageCtx(slug, async (c) => ({ rows: await listCustomers(c, q), cur: c.business.currency })));
  return (
    <>
      <PageHeader title="Customers"><FormDialog title="Add customer" trigger={<><Plus />Add customer</>} action="customer.create" fields={customerFields(d.cur)} /></PageHeader>
      <FilterBar q={q} placeholder="Search customers" />
      <Card>{!d.rows.length ? <Empty title={q ? "No customers match" : "No customers yet"}>{q ? "Try part of the name." : "Add customers to send invoices, track what they owe and remember to follow up."}</Empty> : (
        <Table><THead><TR><TH>Name</TH><TH className="hidden sm:table-cell">Phone</TH><TH className="hidden md:table-cell">Email</TH><TH num>Owes you</TH></TR></THead><TBody>{d.rows.map((r) => (
          <TR key={r.id}><TD className="font-medium"><Link className="hover:underline" href={`/b/${slug}/customers/${r.id}`}>{r.name}</Link></TD><TD className="hidden whitespace-nowrap sm:table-cell">{r.phone ?? "—"}</TD><TD className="hidden md:table-cell">{r.email ?? "—"}</TD><TD num>{r.balance.isZero() ? <span className="text-muted-foreground">Nothing</span> : money(r.balance, d.cur)}</TD></TR>
        ))}</TBody></Table>)}</Card>
    </>
  );
}
