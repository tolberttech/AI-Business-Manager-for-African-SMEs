import type { Metadata } from "next";
import { Plus } from "lucide-react";
import { Empty, PageHeader, Stat, UpgradeWall } from "@/components/bits";
import { FormDialog } from "@/components/form-dialog";
import { MoneyTabs } from "@/components/section-tabs";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { fmtDate, isoDate, money } from "@/lib/format";
import { can, hasFeature } from "@/lib/permissions";
import { accountOpts } from "@/server/options";
import { orNotFound } from "@/server/page";
import { loansSummary } from "@/server/services/reports";
import { pageCtx } from "@/server/session";

export const metadata: Metadata = { title: "Loans" };
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const d = await orNotFound(pageCtx(slug, async (c) => ({ s: await loansSummary(c), accounts: await accountOpts(c), today: isoDate(c.today), cur: c.business.currency, plan: c.plan, role: c.role })));
  const ok = hasFeature(d.plan, "finance_full"), manage = can(d.role, "finance.manage") && ok;
  return (
    <>
      <PageHeader title="Loans and debts" description="Money you borrowed, and money you lent.">{manage && <FormDialog title="Add loan" trigger={<><Plus />Add loan</>} action="loan.create" fields={[
        { name: "direction", label: "Direction", type: "select", required: true, options: [{ value: "BORROWED", label: "I borrowed money" }, { value: "LENT", label: "I lent money" }] }, { name: "counterparty", label: "Person or lender", required: true }, { name: "principal", label: "Amount", type: "money", required: true, half: true }, { name: "interestRate", label: "Interest % a year", type: "number", half: true, hint: "For your reference" }, { name: "accountId", label: "Account the money moved through", type: "select", required: true, options: d.accounts }, { name: "startDate", label: "Date", type: "date", required: true, half: true, defaultValue: d.today }, { name: "dueDate", label: "Due date", type: "date", half: true }, { name: "notes", label: "Notes", type: "textarea" },
      ]} />}</PageHeader>
      <MoneyTabs slug={slug} active="loans" />
      {!ok && !d.s.loans.length ? <UpgradeWall feature="finance_full" slug={slug} canBill={can(d.role, "billing.manage")} /> : <>
        <div className="mb-4 grid grid-cols-2 gap-3 sm:max-w-lg"><Stat label="You owe" value={money(d.s.weOwe, d.cur)} /><Stat label="Owed to you" value={money(d.s.owedToUs, d.cur)} /></div>
        <Card>{!d.s.loans.length ? <Empty title="No loans recorded">Loans are kept apart from profit. Only the interest counts as a cost or income.</Empty> : <Table><THead><TR><TH>Person or lender</TH><TH className="hidden sm:table-cell">Taken</TH><TH>Due</TH><TH num>Outstanding</TH><TH /></TR></THead><TBody>{d.s.loans.map((l) => (
          <TR key={l.id}><TD><span className="font-medium">{l.counterparty}</span><span className="block text-xs text-muted-foreground">{l.direction === "BORROWED" ? "You borrowed" : "You lent"}{l.interestRate.isZero() ? "" : ` at ${l.interestRate}%`}</span></TD><TD className="hidden whitespace-nowrap sm:table-cell">{fmtDate(l.startDate)}</TD><TD className="whitespace-nowrap">{fmtDate(l.dueDate)}</TD><TD num>{l.outstanding.isZero() ? <Badge variant="success">Settled</Badge> : money(l.outstanding, l.currency)}<span className="block text-xs text-muted-foreground">of {money(l.principal, l.currency)}</span></TD>
            <TD num>{manage && l.outstanding.gt(0) && <FormDialog title="Record repayment" trigger="Repayment" variant="outline" size="sm" action="loan.pay" hidden={{ loanId: l.id }} fields={[{ name: "principal", label: "Loan amount repaid", type: "money", required: true, half: true, defaultValue: l.outstanding.toFixed(2) }, { name: "interest", label: "Interest", type: "money", half: true }, { name: "accountId", label: "Account", type: "select", required: true, half: true, options: d.accounts.filter((a) => a.currency === l.currency) }, { name: "date", label: "Date", type: "date", required: true, half: true, defaultValue: d.today }]} />}</TD></TR>
        ))}</TBody></Table>}</Card></>}
    </>
  );
}
