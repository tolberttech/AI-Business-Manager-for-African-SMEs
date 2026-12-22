import type { Metadata } from "next";
import { PageHeader } from "@/components/bits";
import { FormDialog } from "@/components/form-dialog";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { fmtMonth, isoDate, money } from "@/lib/format";
import { can } from "@/lib/permissions";
import { requirePermission } from "@/server/context";
import { notFound } from "@/server/errors";
import { accountOpts } from "@/server/options";
import { orNotFound } from "@/server/page";
import { pageCtx } from "@/server/session";

export const metadata: Metadata = { title: "Payroll" };
export default async function Page({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const { r, acc, today, cur, role } = await orNotFound(pageCtx(slug, async (c) => {
    requirePermission(c, "payroll.manage");
    const r = await c.db.payrollRun.findUnique({ where: { id }, include: { payslips: { include: { employee: true }, orderBy: { employee: { name: "asc" } } } } });
    if (!r) throw notFound("Payroll");
    return { r, acc: (await accountOpts(c)).filter((a) => a.currency === c.business.currency), today: isoDate(c.today), cur: c.business.currency, role: c.role };
  }));
  const m = (n: { toString(): string }) => money(n, cur);
  return (
    <>
      <PageHeader title={<span className="flex items-center gap-3">Payroll for {fmtMonth(r.month)}{r.paidAt ? <Badge variant="success">Paid</Badge> : <Badge variant="warning">Not paid</Badge>}</span>} description={`${m(r.totalNet)} for ${r.payslips.length} ${r.payslips.length === 1 ? "employee" : "employees"}`}>{!r.paidAt && can(role, "finance.manage") && <FormDialog title="Record salaries as paid" description={`${m(r.totalNet)} will be recorded as leaving the account you choose. This doesn't send money, and payslips can't be changed afterwards.`} trigger="Record as paid" action="payroll.pay" submit="Record payment" hidden={{ id }} fields={[{ name: "accountId", label: "Paid from", type: "select", required: true, options: acc }, { name: "date", label: "Date", type: "date", required: true, defaultValue: today }]} />}</PageHeader>
      <Card><Table><THead><TR><TH>Employee</TH><TH num>Salary</TH><TH num>Allowances</TH><TH num>Deductions</TH><TH num>Net pay</TH><TH /></TR></THead><TBody>{r.payslips.map((p) => <TR key={p.id}><TD className="font-medium">{p.employee.name}</TD><TD num>{m(p.gross)}</TD><TD num>{m(p.allowances)}</TD><TD num>{m(p.deductions)}</TD><TD num className="font-medium">{m(p.net)}</TD><TD num>{!r.paidAt && <FormDialog title={`Payslip for ${p.employee.name}`} trigger="Adjust" variant="ghost" size="sm" action="payslip.update" hidden={{ id: p.id }} fields={[{ name: "allowances", label: "Allowances and bonuses", type: "money", half: true, defaultValue: p.allowances.toFixed(2) }, { name: "deductions", label: "Deductions, tax and advances", type: "money", half: true, defaultValue: p.deductions.toFixed(2) }]} />}</TD></TR>)}</TBody></Table></Card>
      <p className="mt-3 text-xs text-muted-foreground">Payroll taxes and social security aren&apos;t calculated for you. Enter them as deductions.</p>
    </>
  );
}
