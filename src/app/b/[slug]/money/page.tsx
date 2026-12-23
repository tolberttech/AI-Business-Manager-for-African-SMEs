import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeftRight, Banknote, Landmark, Plus, Smartphone } from "lucide-react";
import { Empty, PageHeader } from "@/components/bits";
import { ActionButton, FormDialog } from "@/components/form-dialog";
import { MoneyTabs } from "@/components/section-tabs";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { CURRENCIES } from "@/lib/countries";
import { fmtDate, isoDate, money, titleCase } from "@/lib/format";
import { D, sum } from "@/lib/money";
import { can, hasFeature } from "@/lib/permissions";
import { categoryOpts, accountOpts } from "@/server/options";
import { orNotFound } from "@/server/page";
import { listAccounts } from "@/server/services/finance";
import { pageCtx } from "@/server/session";

export const metadata: Metadata = { title: "Money" };
const ICON = { CASH: Banknote, BANK: Landmark, MOBILE_MONEY: Smartphone };
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const d = await orNotFound(pageCtx(slug, async (c) => ({
    accounts: await listAccounts(c), opts: await accountOpts(c), income: await categoryOpts(c, "INCOME"), expense: await categoryOpts(c, "EXPENSE"), today: isoDate(c.today), cur: c.business.currency, role: c.role, plan: c.plan,
    rates: await c.db.exchangeRate.findMany({ orderBy: [{ date: "desc" }], take: 12 }),
    transfers: await c.db.transfer.findMany({ orderBy: [{ date: "desc" }, { createdAt: "desc" }], take: 10, include: { fromAccount: true, toAccount: true } }),
  })));
  const manage = can(d.role, "finance.manage"), full = hasFeature(d.plan, "finance_full");
  const multi = new Set(d.opts.map((o) => o.currency)).size > 1;
  const purposes = (["OPERATIONAL", "SAVINGS", "EMERGENCY", "OTHER"] as const).map((p) => ({ p, total: sum(d.accounts.filter((a) => a.purpose === p).map((a) => a.baseBalance)), n: d.accounts.filter((a) => a.purpose === p).length })).filter((x) => x.n);
  const txFields = (type: "INCOME" | "EXPENSE") => [
    { name: "amount", label: "Amount", type: "money" as const, required: true, half: true }, { name: "date", label: "Date", type: "date" as const, required: true, half: true, defaultValue: d.today },
    { name: "accountId", label: type === "INCOME" ? "Received into" : "Paid from", type: "select" as const, required: true, options: d.opts }, { name: "categoryId", label: "Category", type: "select" as const, required: true, options: type === "INCOME" ? d.income : d.expense },
    { name: "description", label: "Description", required: true, placeholder: type === "INCOME" ? "What was it for?" : "What did you pay for?" }, { name: "reference", label: "Reference", half: true }, { name: "receiptFileId", label: "Receipt photo or PDF", type: "file" as const, half: true },
  ];
  return (
    <>
      <PageHeader title="Money">{manage && <><FormDialog title="Record income" description="For money that didn't come from an invoice or recorded sale." trigger="Income" variant="outline" action="transaction.create" hidden={{ kind: "INCOME" }} fields={txFields("INCOME")} /><FormDialog title="Record expense" trigger={<><Plus />Expense</>} action="transaction.create" hidden={{ kind: "EXPENSE" }} fields={txFields("EXPENSE")} /></>}</PageHeader>
      <MoneyTabs slug={slug} active="" />
      <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <p><span className="text-muted-foreground">Total </span><span className="text-lg font-semibold tabular-nums">{money(sum(d.accounts.map((a) => a.baseBalance)), d.cur)}</span></p>
        {purposes.length > 1 && purposes.map((p) => <p key={p.p} className="tabular-nums"><span className="text-muted-foreground">{titleCase(p.p)} </span>{money(p.total, d.cur)}</p>)}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {d.accounts.map((a) => { const Icon = ICON[a.type]; return (
          <Card key={a.id} className="p-5">
            <div className="flex items-start gap-3"><Icon className="mt-0.5 size-5 text-muted-foreground" /><div className="min-w-0 flex-1"><Link href={`/b/${slug}/money/transactions?account=${a.id}`} className="block truncate font-medium hover:underline">{a.name}</Link><p className="truncate text-xs text-muted-foreground">{titleCase(a.type)}{a.accountNumber ? ` · ${a.accountNumber}` : ""}</p></div>{a.purpose !== "OPERATIONAL" && <Badge>{titleCase(a.purpose)}</Badge>}</div>
            <p className={`mt-3 text-xl font-semibold tabular-nums ${a.balance.isNegative() ? "text-destructive" : ""}`}>{money(a.balance, a.currency)}</p>
            {a.currency !== d.cur && <p className="text-xs text-muted-foreground tabular-nums">{a.baseBalance ? `about ${money(a.baseBalance, d.cur)}` : "No exchange rate"}</p>}
            {can(d.role, "records.delete") && a.balance.isZero() && d.accounts.length > 1 && <div className="mt-2 -ml-3"><ActionButton action="account.archive" input={{ id: a.id }} trigger="Close account" variant="ghost" confirm={`${a.name} will be hidden. Its past transactions are kept.`} confirmLabel="Close account" /></div>}
          </Card>
        ); })}
        {manage && <Card className="grid place-items-center border-dashed p-5"><div className="flex flex-wrap justify-center gap-2">
          <FormDialog title="Add account" trigger={<><Plus />Add account</>} variant="outline" action="account.create" fields={[
            { name: "name", label: "Name", required: true, placeholder: "e.g. MTN MoMo or Ecobank" }, { name: "type", label: "Type", type: "select", required: true, half: true, options: [{ value: "CASH", label: "Cash" }, { value: "BANK", label: "Bank" }, { value: "MOBILE_MONEY", label: "Mobile money" }] },
            { name: "purpose", label: "Used for", type: "select", required: true, half: true, options: [{ value: "OPERATIONAL", label: "Daily operations" }, { value: "SAVINGS", label: "Savings" }, { value: "EMERGENCY", label: "Emergency fund" }, { value: "OTHER", label: "Other" }] },
            { name: "currency", label: "Currency", type: "select", required: true, half: true, defaultValue: d.cur, options: (full ? CURRENCIES : [d.cur]).map((c) => ({ value: c, label: c })) }, { name: "openingBalance", label: "Balance today", type: "money", half: true }, { name: "accountNumber", label: "Account or phone number", hint: "The last few digits are enough." },
          ]} />
          {d.accounts.length > 1 && <FormDialog title="Transfer between accounts" trigger={<><ArrowLeftRight />Transfer</>} variant="outline" action="transfer.create" fields={[
            { name: "fromAccountId", label: "From", type: "select", required: true, options: d.opts }, { name: "toAccountId", label: "To", type: "select", required: true, options: d.opts, defaultValue: d.opts[1]?.value },
            { name: "fromAmount", label: "Amount leaving", type: "money", required: true, half: true }, ...(multi ? [{ name: "toAmount", label: "Amount arriving", type: "money" as const, half: true, hint: "Only if the currencies differ." }] : []), { name: "date", label: "Date", type: "date", required: true, half: true, defaultValue: d.today }, { name: "note", label: "Note", half: true },
          ]} />}
        </div></Card>}
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card className="min-w-0"><CardHeader><CardTitle>Recent transfers</CardTitle></CardHeader>{d.transfers.length ? <div className="pt-2"><Table><THead><TR><TH>Date</TH><TH>From → to</TH><TH num>Amount</TH></TR></THead><TBody>{d.transfers.map((t) => <TR key={t.id}><TD className="whitespace-nowrap">{fmtDate(t.date)}</TD><TD>{t.fromAccount.name} → {t.toAccount.name}{t.note && <span className="block text-xs text-muted-foreground">{t.note}</span>}</TD><TD num>{money(t.fromAmount, t.fromAccount.currency)}{t.fromAccount.currency !== t.toAccount.currency && <span className="block text-xs text-muted-foreground">{money(t.toAmount, t.toAccount.currency)} · {t.fromAmount.gte(t.toAmount) ? `1 ${t.toAccount.currency} = ${D(t.fromAmount).div(t.toAmount).toDecimalPlaces(4)} ${t.fromAccount.currency}` : `1 ${t.fromAccount.currency} = ${D(t.toAmount).div(t.fromAmount).toDecimalPlaces(4)} ${t.toAccount.currency}`}</span>}</TD></TR>)}</TBody></Table></div> : <CardContent className="text-sm text-muted-foreground">Moving money between your accounts shows up here.</CardContent>}</Card>
        <Card className="min-w-0"><CardHeader><CardTitle>Exchange rates</CardTitle>{manage && full && <FormDialog title="Set exchange rate" description={`How many ${d.cur} one unit is worth on this date. Past records keep the rate they were made with.`} trigger="Set rate" variant="outline" size="sm" action="rate.set" fields={[{ name: "currency", label: "Currency", type: "select", required: true, half: true, defaultValue: d.cur === "USD" ? "LRD" : "USD", options: CURRENCIES.filter((c) => c !== d.cur).map((c) => ({ value: c, label: c })) }, { name: "rate", label: `Worth in ${d.cur}`, type: "number", required: true, half: true }, { name: "date", label: "From date", type: "date", required: true, defaultValue: d.today }]} />}</CardHeader>
          {d.rates.length ? <div className="pt-2"><Table><THead><TR><TH>From date</TH><TH>Currency</TH><TH num>Rate</TH></TR></THead><TBody>{d.rates.map((r) => <TR key={r.id}><TD className="whitespace-nowrap">{fmtDate(r.date)}</TD><TD>{r.currency}</TD><TD num>1 {r.currency} = {r.rate.toString()} {d.cur}</TD></TR>)}</TBody></Table></div> : <Empty title="No rates yet">{full ? "Set a rate to use other currencies for accounts, invoices and bills." : "Using more than one currency is part of the Professional plan."}</Empty>}</Card>
      </div>
    </>
  );
}
