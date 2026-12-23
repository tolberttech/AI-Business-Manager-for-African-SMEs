import type { Metadata } from "next";
import Link from "next/link";
import { Download, Mail, MessageCircle } from "lucide-react";
import { Definition, DocStatus, PageHeader } from "@/components/bits";
import { ActionButton, FormDialog } from "@/components/form-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { fmtDate, isoDate, money, qty, titleCase } from "@/lib/format";
import { can } from "@/lib/permissions";
import { emailConfigured } from "@/server/env";
import { accountOpts, METHODS } from "@/server/options";
import { orNotFound } from "@/server/page";
import { reminderText } from "@/server/services/jobs";
import { getInvoice, isOverdue } from "@/server/services/sales";
import { pageCtx } from "@/server/session";

export const metadata: Metadata = { title: "Sale" };
export default async function Page({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const { i, accounts, today, role, biz } = await orNotFound(pageCtx(slug, async (c) => ({ i: await getInvoice(c, id), accounts: await accountOpts(c), today: c.today, role: c.role, biz: c.business })));
  const due = i.total.minus(i.amountPaid), late = isOverdue(i, today);
  const m = (n: { toString(): string }) => money(n, i.currency);
  const manage = can(role, "sales.manage"), del = can(role, "records.delete");
  const open = i.type !== "QUOTATION" && (i.status === "SENT" || i.status === "PARTIAL");
  const quote = i.type === "QUOTATION" && (i.status === "SENT" || i.status === "DRAFT");
  const live = i.status !== "VOID" && i.status !== "DRAFT";
  const label = i.type === "QUOTATION" ? "Quotation" : i.type === "SALE" ? "Sale" : "Invoice";
  const phone = i.customer?.phone?.replace(/[^\d]/g, "");
  const text = open ? reminderText(biz.name, { number: i.number, customer: i.customer?.name ?? "", due: m(due), dueDate: i.dueDate }) : `Hello ${i.customer?.name ?? ""}, here are the details of ${label.toLowerCase()} ${i.number} from ${biz.name}: total ${m(i.total)}.`;
  return (
    <>
      <PageHeader title={<span className="flex items-center gap-3">{i.number}<DocStatus status={i.status} type={i.type} overdue={late} /></span>} description={`${label} for ${i.customer?.name ?? "a walk-in customer"}`}>
        <Button asChild variant="outline"><a href={`/b/${slug}/pdf/invoice/${id}`}><Download />PDF</a></Button>
        {manage && (i.status === "DRAFT" || quote) && <Button asChild variant="outline"><Link href={`/b/${slug}/sales/${id}/edit`}>Edit</Link></Button>}
        {manage && i.status === "DRAFT" && <ActionButton action="invoice.issue" input={{ id }} trigger={i.type === "QUOTATION" ? "Mark as sent" : "Issue invoice"} variant="default" size="default" confirm={i.type === "QUOTATION" ? undefined : "Issuing takes the items out of stock and counts the invoice as revenue. It can't be edited afterwards."} confirmLabel="Issue invoice" />}
        {manage && quote && <ActionButton action="invoice.convert" input={{ id }} trigger="Convert to invoice" variant="default" size="default" />}
        {manage && open && <FormDialog title="Record payment" description={`${m(due)} is due on ${i.number}.`} trigger="Record payment" action="payment.record" submit="Record payment" hidden={{ invoiceId: id }} fields={[
          { name: "amount", label: `Amount (${i.currency})`, type: "money", required: true, half: true, defaultValue: due.toFixed(2) }, { name: "date", label: "Date", type: "date", required: true, half: true, defaultValue: isoDate(today) },
          { name: "accountId", label: "Paid into", type: "select", required: true, options: accounts }, { name: "method", label: "Method", type: "select", required: true, half: true, options: METHODS }, { name: "reference", label: "Reference", half: true },
        ]} />}
      </PageHeader>
      <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0 space-y-4">
          <Card>
            <Table>
              <THead><TR><TH>Item</TH><TH num className="max-sm:hidden">Qty</TH><TH num className="max-sm:hidden">Price</TH><TH num>Amount</TH></TR></THead>
              <TBody>{i.items.map((x) => <TR key={x.id}><TD>{x.productId && can(role, "inventory.view") ? <Link href={`/b/${slug}/inventory/${x.productId}`} className="hover:underline">{x.description}</Link> : x.description}<span className="block text-xs text-muted-foreground sm:hidden">{qty(x.quantity)} × {m(x.unitPrice)}</span></TD><TD num className="max-sm:hidden">{qty(x.quantity)}</TD><TD num className="max-sm:hidden">{m(x.unitPrice)}</TD><TD num>{m(x.lineTotal)}</TD></TR>)}</TBody>
            </Table>
            <dl className="ml-auto max-w-xs space-y-1.5 border-t p-4 text-sm tabular-nums">
              {([["Subtotal", m(i.subtotal)], ...(i.discount.isZero() ? [] : [["Discount", `-${m(i.discount)}`]]), ...(i.taxRate.isZero() ? [] : [[`${biz.taxName} (${i.taxRate}%)`, m(i.taxAmount)]])] as [string, string][]).map(([k, v]) => <div key={k} className="flex justify-between gap-4"><dt className="text-muted-foreground">{k}</dt><dd>{v}</dd></div>)}
              <div className="flex justify-between gap-4 border-t pt-2 text-base font-semibold"><dt>Total</dt><dd>{m(i.total)}</dd></div>
              {i.type !== "QUOTATION" && live && <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Still due</dt><dd className={late ? "font-medium text-destructive" : ""}>{m(due)}</dd></div>}
            </dl>
          </Card>
          {i.payments.length > 0 && (
            <Card><CardHeader><CardTitle>Payments</CardTitle></CardHeader><CardContent className="px-0 pb-0">
              <Table><THead><TR><TH>Receipt</TH><TH>Date</TH><TH className="hidden sm:table-cell">Method</TH><TH num>Amount</TH><TH /></TR></THead>
                <TBody>{i.payments.map((p) => <TR key={p.id}><TD><a className="font-medium hover:underline" href={`/b/${slug}/pdf/receipt/${p.id}`}>{p.receiptNumber}</a></TD><TD className="whitespace-nowrap">{fmtDate(p.date)}</TD><TD className="hidden sm:table-cell">{titleCase(p.method)}{p.reference && <span className="text-muted-foreground"> · {p.reference}</span>}</TD><TD num>{m(p.amount)}</TD><TD num>{manage && del && <ActionButton action="payment.reverse" input={{ id: p.id }} trigger="Reverse" variant="ghost" confirm={`Receipt ${p.receiptNumber} for ${m(p.amount)} will be removed and the money taken back out of ${p.account.name}.`} confirmLabel="Reverse payment" />}</TD></TR>)}</TBody></Table>
            </CardContent></Card>
          )}
        </div>
        <div className="space-y-4">
          <Card><CardContent><Definition items={[["Customer", i.customer ? <Link key="c" className="text-primary hover:underline" href={`/b/${slug}/customers/${i.customer.id}`}>{i.customer.name}</Link> : "Walk-in"], ["Date", fmtDate(i.issueDate)], ...(i.type === "SALE" ? [] : [[i.type === "QUOTATION" ? "Valid until" : "Due", fmtDate(i.dueDate)] as [string, string]]), ...(i.currency !== biz.currency ? [["Exchange rate", `1 ${i.currency} = ${i.exchangeRate} ${biz.currency}`] as [string, string]] : []), ...(i.lastReminderAt ? [["Last reminder", fmtDate(i.lastReminderAt)] as [string, string]] : [])]} />{i.notes && <p className="mt-4 border-t pt-4 text-sm whitespace-pre-wrap text-muted-foreground">{i.notes}</p>}</CardContent></Card>
          {live && i.customer && manage && (
            <Card><CardHeader><CardTitle>Send to customer</CardTitle></CardHeader><CardContent className="space-y-2">
              {phone && <Button asChild variant="outline" className="w-full"><a target="_blank" rel="noreferrer" href={`https://wa.me/${phone}?text=${encodeURIComponent(text)}`}><MessageCircle />{open ? "WhatsApp reminder" : "WhatsApp"}</a></Button>}
              {i.customer.email && emailConfigured() && <div className="flex gap-2 [&>*]:flex-1"><ActionButton action="invoice.email" input={{ id }} trigger={<><Mail />Email PDF</>} size="default" confirm={`${i.number} will be emailed to ${i.customer.email}.`} confirmLabel="Send email" />{open && <ActionButton action="invoice.remind" input={{ id }} trigger="Email reminder" size="default" confirm={`A payment reminder for ${m(due)} will be emailed to ${i.customer.email}.`} confirmLabel="Send reminder" />}</div>}
              {!phone && !i.customer.email && <p className="text-sm text-muted-foreground">Add a phone number or email to {i.customer.name} to share this.</p>}
              {i.customer.email && !emailConfigured() && !phone && <p className="text-sm text-muted-foreground">Email isn&apos;t set up on this server yet. Download the PDF to share it.</p>}
            </CardContent></Card>
          )}
          {manage && del && i.status !== "VOID" && i.status !== "ACCEPTED" && <ActionButton action="invoice.void" input={{ id }} trigger={`Void ${label.toLowerCase()}`} variant="ghost" confirm={i.amountPaid.isZero() ? `${i.number} will be cancelled permanently${i.type !== "QUOTATION" && live ? " and its items returned to stock" : ""}. The number stays in your records.` : "Reverse the payments first, then void this document."} confirmLabel="Void" />}
        </div>
      </div>
    </>
  );
}
