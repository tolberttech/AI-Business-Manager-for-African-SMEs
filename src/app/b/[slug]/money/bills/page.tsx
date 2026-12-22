import type { Metadata } from "next";
import { Plus } from "lucide-react";
import { Empty, PageHeader } from "@/components/bits";
import { ActionButton, FormDialog } from "@/components/form-dialog";
import { MoneyTabs } from "@/components/section-tabs";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { fmtDate, isoDate, money } from "@/lib/format";
import { can, hasFeature } from "@/lib/permissions";
import { accountOpts, categoryOpts, currencyOpts, supplierOpts } from "@/server/options";
import { orNotFound } from "@/server/page";
import { requirePermission } from "@/server/context";
import { pageCtx } from "@/server/session";

export const metadata: Metadata = { title: "Bills" };
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const d = await orNotFound(pageCtx(slug, async (c) => { requirePermission(c, "finance.view"); return {
    bills: await c.db.bill.findMany({ include: { supplier: true, category: true }, orderBy: [{ billDate: "desc" }, { createdAt: "desc" }], take: 200 }), accounts: await accountOpts(c), cats: await categoryOpts(c, "EXPENSE"), sup: await supplierOpts(c), cur: await currencyOpts(c), today: c.today, role: c.role, plan: c.plan, base: c.business.currency }; }));
  const manage = can(d.role, "finance.manage");
  const rows = d.bills.map((b) => ({ ...b, due: b.total.minus(b.amountPaid) })).sort((a, b) => Number(b.due.gt(0) && !b.voidedAt) - Number(a.due.gt(0) && !a.voidedAt));
  return (
    <>
      <PageHeader title="Bills" description="What you owe suppliers and service providers.">{manage && hasFeature(d.plan, "finance_full") && <FormDialog title="Add bill" description="For costs you will pay later. Stock purchases create their own bills." trigger={<><Plus />Add bill</>} action="bill.create" fields={[
        { name: "description", label: "What is it for?", required: true }, { name: "total", label: "Amount", type: "money", required: true, half: true }, { name: "currency", label: "Currency", type: "select", required: true, half: true, options: d.cur, defaultValue: d.base }, { name: "categoryId", label: "Category", type: "select", required: true, half: true, options: d.cats }, { name: "supplierId", label: "Supplier", type: "select", half: true, options: d.sup }, { name: "billDate", label: "Bill date", type: "date", required: true, half: true, defaultValue: isoDate(d.today) }, { name: "dueDate", label: "Due date", type: "date", half: true },
      ]} />}</PageHeader>
      <MoneyTabs slug={slug} active="bills" />
      <Card>{!rows.length ? <Empty title="No bills yet">{hasFeature(d.plan, "finance_full") ? "Add a bill to remember what you owe and when it is due." : "Bills are part of the Professional plan. You can still record expenses when you pay them."}</Empty> : (
        <Table><THead><TR><TH>Bill</TH><TH className="hidden sm:table-cell">Supplier</TH><TH>Due</TH><TH>Status</TH><TH num>Left to pay</TH><TH /></TR></THead><TBody>{rows.map((b) => { const open = b.due.gt(0) && !b.voidedAt, late = open && b.dueDate && b.dueDate < d.today; return (
          <TR key={b.id}><TD><span className="font-medium">{b.description}</span><span className="block text-xs text-muted-foreground">{b.number} · {fmtDate(b.billDate)}{b.category && ` · ${b.category.name}`}</span></TD><TD className="hidden sm:table-cell">{b.supplier?.name ?? "—"}</TD><TD className="whitespace-nowrap">{fmtDate(b.dueDate)}</TD><TD>{b.voidedAt ? <Badge variant="outline">Void</Badge> : !open ? <Badge variant="success">Paid</Badge> : late ? <Badge variant="danger">Overdue</Badge> : b.amountPaid.gt(0) ? <Badge variant="warning">Part paid</Badge> : <Badge>Unpaid</Badge>}</TD>
            <TD num>{money(b.voidedAt ? 0 : b.due, b.currency)}<span className="block text-xs text-muted-foreground">of {money(b.total, b.currency)}</span></TD>
            <TD num><span className="inline-flex gap-1">{manage && open && <FormDialog title={`Pay ${b.number}`} description={`${money(b.due, b.currency)} is left to pay. This records the payment; it doesn't send money.`} trigger="Pay" variant="outline" size="sm" action="bill.pay" submit="Record payment" hidden={{ billId: b.id }} fields={[{ name: "amount", label: `Amount (${b.currency})`, type: "money", required: true, half: true, defaultValue: b.due.toFixed(2) }, { name: "date", label: "Date", type: "date", required: true, half: true, defaultValue: isoDate(d.today) }, { name: "accountId", label: "Paid from", type: "select", required: true, options: d.accounts }]} />}
              {can(d.role, "records.delete") && open && b.amountPaid.isZero() && !b.isInventory && <ActionButton action="bill.void" input={{ id: b.id }} trigger="Void" variant="ghost" confirm={`${b.number} will no longer count as an expense or a debt.`} confirmLabel="Void bill" />}</span></TD></TR>); })}</TBody></Table>)}</Card>
    </>
  );
}
