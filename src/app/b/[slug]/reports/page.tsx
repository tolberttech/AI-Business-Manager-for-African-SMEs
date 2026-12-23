import type { Metadata } from "next";
import { Download } from "lucide-react";
import { Empty, PageHeader, Tabs, UpgradeWall } from "@/components/bits";
import { TrendChart } from "@/components/charts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { isoDate } from "@/lib/format";
import { can, hasFeature } from "@/lib/permissions";
import { requirePermission } from "@/server/context";
import { orNotFound } from "@/server/page";
import { buildReport, isReport, PERIODS, REPORTS, resolveRange, show } from "@/server/services/exports";
import { monthlyTrend } from "@/server/services/reports";
import { pageCtx } from "@/server/session";

export const metadata: Metadata = { title: "Reports" };
export default async function Page({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ report?: string; period?: string; from?: string; to?: string }> }) {
  const { slug } = await params, sp = await searchParams;
  const kind = isReport(sp.report) ? sp.report : "profit";
  const d = await orNotFound(pageCtx(slug, async (c) => {
    requirePermission(c, "finance.view");
    const range = resolveRange(c.today, sp), locked = kind === "comparison" && !hasFeature(c.plan, "advanced_reports");
    return { range, locked, r: locked ? null : await buildReport(c, kind, range), trend: kind === "profit" ? await monthlyTrend(c, 12) : null, canExport: hasFeature(c.plan, "export"), bill: can(c.role, "billing.manage"), cur: c.business.currency };
  }));
  const q = new URLSearchParams({ period: d.range.period, from: isoDate(d.range.from), to: isoDate(d.range.to) });
  const keep = REPORTS[kind].dated ? `&${q}` : "";
  return (
    <>
      <PageHeader title="Reports" description={d.r?.subtitle}>{d.r && (d.canExport ? <><Button asChild variant="outline"><a href={`/b/${slug}/export/${kind}?format=pdf${keep}`}><Download />PDF</a></Button><Button asChild variant="outline"><a href={`/b/${slug}/export/${kind}?format=xlsx${keep}`}><Download />Excel</a></Button></> : <p className="text-sm text-muted-foreground">PDF and Excel exports start on the Starter plan.</p>)}</PageHeader>
      <Tabs active={kind} items={Object.entries(REPORTS).map(([key, v]) => ({ key, label: v.label, href: `/b/${slug}/reports?report=${key}${v.dated ? `&${q}` : ""}` }))} />
      {d.locked || !d.r ? <UpgradeWall feature="advanced_reports" slug={slug} canBill={d.bill} /> : <>
        {REPORTS[kind].dated && <form className="mb-4 flex flex-wrap items-center gap-2"><input type="hidden" name="report" value={kind} />
          <Select key={d.range.period} name="period" defaultValue={d.range.period} aria-label="Period" className="w-auto">{Object.entries(PERIODS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
          {d.range.period === "custom" && <><Input type="date" name="from" aria-label="From" defaultValue={isoDate(d.range.from)} className="w-auto" /><Input type="date" name="to" aria-label="To" defaultValue={isoDate(d.range.to)} className="w-auto" /></>}
          <Button variant="outline">Show</Button></form>}
        <div className="grid items-start gap-4 lg:grid-cols-2">
          {d.r.sections.map((s) => (
            <Card key={s.heading} className={s.cols.length > 2 ? "min-w-0 lg:col-span-2" : "min-w-0"}><CardHeader className="pb-2"><CardTitle>{s.heading}</CardTitle></CardHeader>
              {!s.rows.length ? <Empty title="Nothing in this period" /> : <Table><THead><TR>{s.cols.map((c, i) => <TH key={i} num={!!c.kind && c.kind !== "date"}>{c.label || <span className="sr-only">Line</span>}</TH>)}</TR></THead><TBody>{s.rows.map((r, i) => <TR key={i} className={r.bold ? "font-semibold" : ""}>{r.cells.map((v, j) => <TD key={j} num={!!s.cols[j]!.kind && s.cols[j]!.kind !== "date"}>{show(v, s.cols[j]!.kind, r.currency ?? d.cur)}</TD>)}</TR>)}</TBody></Table>}
              {s.note && <p className="border-t px-4 py-3 text-xs text-muted-foreground">{s.note}</p>}</Card>
          ))}
          {d.trend && <Card className="min-w-0 lg:col-span-2"><CardHeader><CardTitle>Last 12 months</CardTitle></CardHeader><CardContent><TrendChart data={d.trend} currency={d.cur} /></CardContent></Card>}
        </div></>}
    </>
  );
}
