import type { Metadata } from "next";
import { Empty, FilterBar, PageHeader, UpgradeWall } from "@/components/bits";
import { FormDialog } from "@/components/form-dialog";
import { MoneyTabs } from "@/components/section-tabs";
import { Card } from "@/components/ui/card";
import { addMonths, monthStart, parseDate } from "@/lib/dates";
import { fmtMonth, money } from "@/lib/format";
import { can, hasFeature } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { categoryOpts } from "@/server/options";
import { orNotFound } from "@/server/page";
import { budgetStatus } from "@/server/services/finance";
import { pageCtx } from "@/server/session";

export const metadata: Metadata = { title: "Budgets" };
export default async function Page({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ month?: string }> }) {
  const { slug } = await params, sp = await searchParams;
  const d = await orNotFound(pageCtx(slug, async (c) => {
    const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month ?? "") ? parseDate(`${sp.month}-01`) : monthStart(c.today);
    return { month, rows: await budgetStatus(c, month), cats: await categoryOpts(c, "EXPENSE"), cur: c.business.currency, plan: c.plan, role: c.role, now: monthStart(c.today) };
  }));
  const key = d.month.toISOString().slice(0, 7);
  return (
    <>
      <PageHeader title="Budgets" description={`Planned against actual spending in ${fmtMonth(d.month)}.`}>{can(d.role, "finance.manage") && hasFeature(d.plan, "finance_full") && <FormDialog title="Set a budget" trigger="Set budget" action="budget.set" hidden={{ month: key }} fields={[{ name: "categoryId", label: "Category", type: "select", required: true, options: d.cats }, { name: "amount", label: `Limit for ${fmtMonth(d.month)} (${d.cur})`, type: "money", required: true }]} />}</PageHeader>
      <MoneyTabs slug={slug} active="budgets" />
      {!hasFeature(d.plan, "finance_full") ? <UpgradeWall feature="finance_full" slug={slug} canBill={can(d.role, "billing.manage")} /> : <>
        <FilterBar selects={[{ name: "month", label: "This month", value: key, options: [1, 0, -1, -2, -3, -4, -5].map((n) => addMonths(d.now, n)).map((m) => ({ value: m.toISOString().slice(0, 7), label: fmtMonth(m) })) }]} />
        <Card>{!d.rows.length ? <Empty title="No budgets for this month">Set a limit for a category, and you will be warned when spending gets close to it.</Empty> : <ul className="divide-y">{d.rows.map((b) => (
          <li key={b.id} className="p-5 text-sm"><div className="flex flex-wrap justify-between gap-2"><span className="font-medium">{b.category}</span><span className="tabular-nums">{money(b.spent, d.cur)} <span className="text-muted-foreground">of {money(b.budget, d.cur)}</span></span></div>
            <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-muted" role="meter" aria-label={`${b.category} budget used`} aria-valuenow={b.usedPct} aria-valuemin={0} aria-valuemax={100}><div className={cn("h-full rounded-full", b.usedPct > 100 ? "bg-destructive" : b.usedPct >= 90 ? "bg-warning" : "bg-primary")} style={{ width: `${Math.min(100, Math.max(0, b.usedPct))}%` }} /></div>
            <p className={cn("mt-1.5 text-xs", b.usedPct > 100 ? "text-destructive" : "text-muted-foreground")}>{b.usedPct}% used, {b.remaining.isNegative() ? `${money(b.remaining.abs(), d.cur)} over` : `${money(b.remaining, d.cur)} left`}</p></li>
        ))}</ul>}</Card></>}
    </>
  );
}
