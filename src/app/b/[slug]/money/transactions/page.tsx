import type { Metadata } from "next";
import { Paperclip } from "lucide-react";
import { Empty, FilterBar, PageHeader, Pager } from "@/components/bits";
import { ActionButton, FormDialog } from "@/components/form-dialog";
import { MoneyTabs } from "@/components/section-tabs";
import { Card } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { fmtDate, money } from "@/lib/format";
import { can } from "@/lib/permissions";
import { accountOpts } from "@/server/options";
import { orNotFound } from "@/server/page";
import { listTransactions } from "@/server/services/finance";
import { pageCtx } from "@/server/session";

export const metadata: Metadata = { title: "Transactions" };
const KIND: Record<string, string> = { INCOME: "Income", EXPENSE: "Expense", INVOICE_PAYMENT: "Customer payment", BILL_PAYMENT: "Bill payment", PAYROLL: "Salaries", TRANSFER_IN: "Transfer in", TRANSFER_OUT: "Transfer out", LOAN_IN: "Loan received", LOAN_OUT: "Loan paid", OPENING_BALANCE: "Opening balance" };
export default async function Page({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ q?: string; kind?: string; account?: string; page?: string }> }) {
  const { slug } = await params, sp = await searchParams;
  const kind = sp.kind && sp.kind in KIND ? sp.kind : undefined, page = Math.max(1, Math.trunc(Number(sp.page)) || 1);
  const { r, accounts, role } = await orNotFound(pageCtx(slug, async (c) => ({ r: await listTransactions(c, { q: sp.q, kind, accountId: sp.account || undefined, page }), accounts: await accountOpts(c), role: c.role })));
  return (
    <>
      <PageHeader title="Transactions">{can(role, "finance.manage") && <FormDialog title="Add category" trigger="Add category" variant="outline" action="category.create" fields={[{ name: "name", label: "Name", required: true }, { name: "type", label: "For", type: "select", required: true, options: [{ value: "EXPENSE", label: "Expenses" }, { value: "INCOME", label: "Income" }] }]} />}</PageHeader>
      <MoneyTabs slug={slug} active="transactions" />
      <FilterBar q={sp.q} placeholder="Description or reference" selects={[{ name: "kind", label: "All kinds", value: kind, options: Object.entries(KIND).map(([value, label]) => ({ value, label })) }, { name: "account", label: "All accounts", value: sp.account, options: accounts }]} />
      <Card>
        {!r.rows.length ? <Empty title="No transactions found">Income, expenses, payments and transfers all appear here.</Empty> : (
          <Table>
            <THead><TR><TH>Date</TH><TH>Description</TH><TH className="hidden md:table-cell">Kind</TH><TH className="hidden sm:table-cell">Account</TH><TH num>Amount</TH><TH /></TR></THead>
            <TBody>{r.rows.map((t) => (
              <TR key={t.id}>
                <TD className="whitespace-nowrap">{fmtDate(t.date)}</TD>
                <TD><span className="font-medium">{t.description}</span><span className="block text-xs text-muted-foreground">{[t.category?.name, t.reference].filter(Boolean).join(" · ")}{t.receiptFileId && <a className="ml-1 inline-flex items-center gap-0.5 text-primary hover:underline" href={`/b/${slug}/files/${t.receiptFileId}`} target="_blank"><Paperclip className="size-3" />Receipt</a>}</span></TD>
                <TD className="hidden md:table-cell">{KIND[t.kind]}</TD><TD className="hidden sm:table-cell">{t.account.name}</TD>
                <TD num className={t.amount.isNegative() ? "" : "text-accent-foreground"}>{t.amount.isNegative() ? "" : "+"}{money(t.amount, t.currency)}</TD>
                <TD num>{can(role, "records.delete") && ["INCOME", "EXPENSE", "OPENING_BALANCE"].includes(t.kind) && !t.loanId && <ActionButton action="transaction.delete" input={{ id: t.id }} trigger="Delete" variant="ghost" confirm={`“${t.description}” (${money(t.amount.abs(), t.currency)}) will be deleted permanently. The activity log keeps a note of it.`} confirmLabel="Delete" />}</TD>
              </TR>
            ))}</TBody>
          </Table>
        )}
        <Pager page={page} pages={r.pages} params={{ q: sp.q, kind, account: sp.account }} />
      </Card>
    </>
  );
}
