import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, ChevronRight, CircleAlert, Plus } from "lucide-react";
import ReactMarkdown from "react-markdown";
import { Empty, PageHeader, Stat } from "@/components/bits";
import { RankBars, TrendChart } from "@/components/charts";
import { InsightButton } from "@/components/insight-button";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { fmtDate, fmtDateTime, money } from "@/lib/format";
import { hasFeature } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { dashboard, deriveInsights } from "@/server/services/reports";
import { pageCtx } from "@/server/session";

export const metadata: Metadata = { title: "Dashboard" };

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { d, insight, empty, name, currency, plan, tz } = await pageCtx(slug, async (c) => ({
    d: await dashboard(c), name: c.name.split(" ")[0], currency: c.business.currency, plan: c.plan, tz: c.business.timezone,
    insight: await c.db.aiInsight.findFirst({ orderBy: { createdAt: "desc" } }),
    empty: !(await c.db.transaction.findFirst()) && !(await c.db.invoice.findFirst()),
  }));
  const m = (n: { toString(): string }) => money(n, currency);
  const b = `/b/${slug}`;
  const actions = <><Button asChild variant="outline"><Link href={`${b}/sales/new?type=INVOICE`}>New invoice</Link></Button><Button asChild><Link href={`${b}/sales/new?type=SALE`}><Plus />Record sale</Link></Button></>;
  const period = `${fmtDate(d.month.from)} to ${fmtDate(d.month.to)}`;

  if (!d.full)
    return (
      <>
        <PageHeader title={`Hello, ${name}`} description={period}>{actions}</PageHeader>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Sales this month" value={m(d.sales.netSales)} hint={`${d.sales.documents} sales`} href={`${b}/sales`} />
          <Stat label="Customers owe" value={m(d.receivables.total)} href={`${b}/sales?status=OPEN`} />
          <Stat label="Overdue" value={m(d.receivables.overdue)} href={`${b}/sales?status=OVERDUE`} />
          {d.inventory && <Stat label="Low stock" value={String(d.inventory.lowStock.length)} hint="products" href={`${b}/inventory?low=1`} />}
        </div>
      </>
    );

  const insights = deriveInsights(d, slug, m);
  return (
    <>
      <PageHeader title={`Hello, ${name}`} description={`This month so far: ${period}`}>{actions}</PageHeader>
      {empty && (
        <Card className="mb-4 border-primary/40"><Empty title="Start with your first record" action={<><Button asChild><Link href={`${b}/money`}>Add your accounts</Link></Button><Button asChild variant="outline"><Link href={`${b}/customers`}>Add a customer</Link></Button></>}>Enter how much money you have in cash, bank and mobile money. Then record sales and expenses as they happen, and this page fills itself in.</Empty></Card>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Revenue" value={m(d.pl.totalRevenue)} change={d.change.revenue} hint="vs same days last month" href={`${b}/reports`} />
        <Stat label="Expenses" value={m(d.pl.totalExpenses)} change={d.change.expenses} goodWhenUp={false} hint={d.pl.cogs.isZero() ? undefined : `plus ${m(d.pl.cogs)} cost of goods`} href={`${b}/reports`} />
        <Stat label="Net profit" value={m(d.pl.netProfit)} change={d.change.profit} hint={d.pl.netMargin !== null ? `${d.pl.netMargin}% of revenue` : undefined} tone={d.pl.netProfit.isNegative() ? "danger" : undefined} href={`${b}/reports`} />
        <Stat label="Cash balance" value={m(d.cash)} hint={d.unconverted.length ? `Excludes ${d.unconverted.join(", ")}: no exchange rate` : `${d.accounts.length} ${d.accounts.length === 1 ? "account" : "accounts"}`} href={`${b}/money`} />
        <Stat label="Customers owe you" value={m(d.receivables.total)} hint={d.receivables.overdue.gt(0) ? `${m(d.receivables.overdue)} overdue` : "Nothing overdue"} href={`${b}/reports?report=receivables`} />
        <Stat label="You owe" value={m(d.payables.total.plus(d.loans.weOwe))} hint={d.loans.weOwe.gt(0) ? `includes ${m(d.loans.weOwe)} in loans` : "bills and loans"} href={`${b}/reports?report=payables`} />
        <Stat label="Stock value" value={m(d.inventory?.value ?? 0)} hint="at cost" href={`${b}/inventory`} />
        <Stat label="Low stock" value={String(d.inventory?.lowStock.length ?? 0)} hint={(d.inventory?.lowStock.length ?? 0) === 1 ? "product" : "products"} href={`${b}/inventory?low=1`} />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <div className="min-w-0 space-y-4">
          <Card className="min-w-0"><CardHeader><CardTitle>Revenue and costs, last 6 months</CardTitle></CardHeader><CardContent><TrendChart data={d.trend} currency={currency} /></CardContent></Card>
          <Card className="min-w-0">
            <CardHeader>
              <div><CardTitle>AI recommendations</CardTitle><CardDescription className="mt-1">{insight ? `Written ${fmtDateTime(insight.createdAt, tz)}` : "Advice based on your own records"}</CardDescription></div>
              {hasFeature(plan, "insights") && <InsightButton again={!!insight} />}
            </CardHeader>
            <CardContent>{insight ? <div className="prose-chat text-sm"><ReactMarkdown disallowedElements={["img"]}>{insight.content}</ReactMarkdown></div> : <p className="text-sm text-muted-foreground">{hasFeature(plan, "insights") ? "The assistant reviews your profit, cash, debts and stock, then suggests what to do next. Uses one AI message." : <>Included from the Professional plan. <Link href={`${b}/settings/billing`} className="text-primary underline">See plans</Link></>}</p>}</CardContent>
          </Card>
        </div>
        <div className="min-w-0 space-y-4">
          <Card className="min-w-0">
            <CardHeader><CardTitle>Needs attention</CardTitle></CardHeader>
            <CardContent className="px-2 py-3">
              {!insights.length && <p className="flex items-center gap-2 px-3 py-6 text-sm text-muted-foreground"><CheckCircle2 className="size-4 text-primary" />Nothing urgent right now.</p>}
              <ul>{insights.map((i) => {
                const Icon = i.level === "critical" ? CircleAlert : i.level === "good" ? CheckCircle2 : AlertTriangle;
                return <li key={i.title}><Link href={i.href} className="flex items-start gap-3 rounded-md px-3 py-2.5 text-sm hover:bg-muted"><Icon className={cn("mt-0.5 size-4 shrink-0", i.level === "critical" ? "text-destructive" : i.level === "good" ? "text-primary" : "text-warning")} /><span className="min-w-0 flex-1"><span className="font-medium">{i.title}</span><span className="mt-0.5 block text-muted-foreground">{i.detail}</span></span><ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" /></Link></li>;
              })}</ul>
            </CardContent>
          </Card>
          <Card className="min-w-0"><CardHeader><CardTitle>Where the money went</CardTitle></CardHeader><CardContent>{d.pl.expenses.length ? <RankBars currency={currency} rows={d.pl.expenses.slice(0, 6).map((e) => ({ name: e.name, value: e.amount.toNumber() }))} /> : <p className="text-sm text-muted-foreground">No expenses recorded this month.</p>}</CardContent></Card>
        </div>
      </div>
    </>
  );
}
