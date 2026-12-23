import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { Empty, PageHeader, UpgradeWall } from "@/components/bits";
import { employeeFields } from "@/components/employee-fields";
import { FormDialog } from "@/components/form-dialog";
import { TeamTabs } from "@/components/section-tabs";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { isoDate, money } from "@/lib/format";
import { can, hasFeature } from "@/lib/permissions";
import { loginOpts } from "@/server/options";
import { orNotFound } from "@/server/page";
import { listEmployees, performanceSummary } from "@/server/services/people";
import { pageCtx } from "@/server/session";

export const metadata: Metadata = { title: "Employees" };
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const d = await orNotFound(pageCtx(slug, async (c) => ({ rows: await listEmployees(c, true), perf: await performanceSummary(c), logins: await loginOpts(c), today: isoDate(c.today), cur: c.business.currency, role: c.role, plan: c.plan })));
  const ok = hasFeature(d.plan, "hr"), pay = can(d.role, "payroll.manage");
  const perf = new Map(d.perf.map((p) => [p.id, p]));
  if (!ok && !d.rows.length) return <><PageHeader title="Employees" /><UpgradeWall feature="hr" slug={slug} canBill={can(d.role, "billing.manage")} /></>;
  return (
    <>
      <PageHeader title="Employees">{ok && can(d.role, "hr.manage") && <FormDialog title="Add employee" trigger={<><Plus />Add employee</>} action="employee.create" fields={employeeFields(d.cur, d.today, d.logins)} />}</PageHeader>
      <TeamTabs slug={slug} active="" />
      <Card>{!d.rows.length ? <Empty title="No employees yet">Add your staff to record attendance, leave and salaries.</Empty> : <Table><THead><TR><TH>Name</TH><TH className="hidden sm:table-cell">Department</TH><TH num>Attendance</TH><TH num className="hidden md:table-cell">Tasks done</TH>{pay && <TH num>Salary</TH>}</TR></THead><TBody>{d.rows.map((e) => { const p = perf.get(e.id); return <TR key={e.id}><TD><Link className="font-medium hover:underline" href={`/b/${slug}/team/${e.id}`}>{e.name}</Link>{!e.active && <Badge variant="outline" className="ml-2">Left</Badge>}<span className="block text-xs text-muted-foreground">{e.jobTitle}</span></TD><TD className="hidden sm:table-cell">{e.department?.name ?? "—"}</TD><TD num>{p?.attendancePct != null ? `${p.attendancePct}%` : "—"}</TD><TD num className="hidden md:table-cell">{p?.tasksTotal ? `${p.tasksDone} of ${p.tasksTotal}` : "—"}</TD>{pay && <TD num>{e.salary ? money(e.salary, d.cur) : "—"}</TD>}</TR>; })}</TBody></Table>}</Card>
      {d.rows.length > 0 && <p className="mt-3 text-xs text-muted-foreground">Attendance and tasks cover the last three months.</p>}
    </>
  );
}
