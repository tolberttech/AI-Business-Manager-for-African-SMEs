import type { Metadata } from "next";
import Link from "next/link";
import { Empty, PageHeader, UpgradeWall } from "@/components/bits";
import { FormDialog } from "@/components/form-dialog";
import { TeamTabs } from "@/components/section-tabs";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { fmtDate, fmtMonth, isoDate, money } from "@/lib/format";
import { can, hasFeature } from "@/lib/permissions";
import { requirePermission } from "@/server/context";
import { orNotFound } from "@/server/page";
import { pageCtx } from "@/server/session";

export const metadata: Metadata = { title: "Payroll" };
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const d = await orNotFound(pageCtx(slug, async (c) => { requirePermission(c, "payroll.manage"); return { rows: await c.db.payrollRun.findMany({ include: { _count: { select: { payslips: true } } }, orderBy: { month: "desc" }, take: 60 }), month: isoDate(c.today).slice(0, 7), cur: c.business.currency, ok: hasFeature(c.plan, "hr"), bill: can(c.role, "billing.manage") }; }));
  return (
    <>
      <PageHeader title="Payroll">{d.ok && <FormDialog title="Prepare payroll" description="Creates a payslip for every active employee with a salary. You can adjust each one before paying." trigger="Prepare payroll" action="payroll.create" submit="Prepare" fields={[{ name: "month", label: "Month", type: "month", required: true, defaultValue: d.month }]} />}</PageHeader>
      <TeamTabs slug={slug} active="payroll" />
      {!d.ok && !d.rows.length ? <UpgradeWall feature="hr" slug={slug} canBill={d.bill} /> : <Card>{!d.rows.length ? <Empty title="No payroll yet">Prepare the month&apos;s salaries, check them, then record the payment.</Empty> : <Table><THead><TR><TH>Month</TH><TH num>Employees</TH><TH>Status</TH><TH num>Total</TH></TR></THead><TBody>{d.rows.map((r) => <TR key={r.id}><TD><Link className="font-medium hover:underline" href={`/b/${slug}/team/payroll/${r.id}`}>{fmtMonth(r.month)}</Link></TD><TD num>{r._count.payslips}</TD><TD>{r.paidAt ? <Badge variant="success">Paid {fmtDate(r.paidAt)}</Badge> : <Badge variant="warning">Not paid</Badge>}</TD><TD num>{money(r.totalNet, d.cur)}</TD></TR>)}</TBody></Table>}</Card>}
    </>
  );
}
