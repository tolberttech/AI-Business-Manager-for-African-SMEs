import type { Metadata } from "next";
import { Definition, Empty, PageHeader, Stat } from "@/components/bits";
import { employeeFields } from "@/components/employee-fields";
import { ActionButton, FormDialog } from "@/components/form-dialog";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { fmtDate, fmtMonth, isoDate, money, titleCase } from "@/lib/format";
import { can, hasFeature } from "@/lib/permissions";
import { requirePermission } from "@/server/context";
import { notFound } from "@/server/errors";
import { loginOpts } from "@/server/options";
import { orNotFound } from "@/server/page";
import { performanceSummary } from "@/server/services/people";
import { pageCtx } from "@/server/session";

export const metadata: Metadata = { title: "Employee" };
export default async function Page({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const d = await orNotFound(pageCtx(slug, async (c) => {
    requirePermission(c, "hr.view");
    const pay = can(c.role, "payroll.manage");
    const e = await c.db.employee.findUnique({ where: { id }, include: { department: true, reviews: { orderBy: { date: "desc" } }, leaves: { orderBy: { startDate: "desc" }, take: 20 }, tasks: { orderBy: { createdAt: "desc" }, take: 20 } } });
    if (!e) throw notFound("Employee");
    return { e, slips: pay ? await c.db.payslip.findMany({ where: { employeeId: id }, include: { payrollRun: true }, orderBy: { payrollRun: { month: "desc" } }, take: 12 }) : [], p: (await performanceSummary(c, id))[0], logins: await loginOpts(c), today: isoDate(c.today), cur: c.business.currency, role: c.role, plan: c.plan, pay };
  }));
  const { e, p } = d, edit = can(d.role, "hr.manage") && hasFeature(d.plan, "hr");
  const list = "divide-y text-sm [&>li]:flex [&>li]:items-start [&>li]:justify-between [&>li]:gap-3 [&>li]:py-2.5";
  return (
    <>
      <PageHeader title={<span className="flex items-center gap-3">{e.name}{!e.active && <Badge variant="outline">Left</Badge>}</span>} description={[e.jobTitle, e.department?.name].filter(Boolean).join(", ")}>{edit && <>
        <FormDialog title="Edit employee" trigger="Edit" variant="outline" action="employee.update" hidden={{ id }} fields={employeeFields(d.cur, d.today, d.logins, { ...e, department: e.department?.name, startDate: isoDate(e.startDate), salary: e.salary.toFixed(2) })} />
        <FormDialog title="Add review" trigger="Add review" action="review.create" hidden={{ employeeId: id }} fields={[{ name: "date", label: "Date", type: "date", required: true, half: true, defaultValue: d.today }, { name: "rating", label: "Rating", type: "select", required: true, half: true, defaultValue: "3", options: ["1: Poor", "2: Needs work", "3: Good", "4: Very good", "5: Excellent"].map((l) => ({ value: l[0]!, label: l })) }, { name: "summary", label: "Summary", type: "textarea", required: true }]} /></>}</PageHeader>
      {p && <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4"><Stat label="Attendance" value={p.attendancePct === null ? "No records" : `${p.attendancePct}%`} hint={`${p.absent} absent, ${p.late} late in 3 months`} /><Stat label="Tasks done" value={`${p.tasksDone} of ${p.tasksTotal}`} hint="last 3 months" /><Stat label="Finished on time" value={p.onTimePct === null ? "No records" : `${p.onTimePct}%`} /><Stat label="Average rating" value={p.averageRating === null ? "No reviews" : `${p.averageRating} of 5`} hint="latest reviews" /></div>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card><CardHeader><CardTitle>Details</CardTitle></CardHeader><CardContent><Definition items={[["Phone", e.phone], ["Email", e.email], ["Started", fmtDate(e.startDate)], ...(d.pay ? [["Monthly salary", money(e.salary, d.cur)] as [string, string]] : [])]} />{e.responsibilities && <p className="mt-4 border-t pt-4 text-sm whitespace-pre-wrap">{e.responsibilities}</p>}</CardContent></Card>
        <Card><CardHeader><CardTitle>Reviews</CardTitle></CardHeader>{e.reviews.length ? <CardContent><ul className={list}>{e.reviews.map((r) => <li key={r.id}><span className="whitespace-pre-wrap">{r.summary}<span className="block text-xs text-muted-foreground">{fmtDate(r.date)}</span></span><Badge>{r.rating} of 5</Badge></li>)}</ul></CardContent> : <Empty title="No reviews yet" />}</Card>
        <Card><CardHeader><CardTitle>Tasks</CardTitle></CardHeader>{e.tasks.length ? <CardContent><ul className={list}>{e.tasks.map((t) => <li key={t.id}><span>{t.title}<span className="block text-xs text-muted-foreground">Due {fmtDate(t.dueDate)}</span></span><Badge variant={t.status === "DONE" ? "success" : "neutral"}>{titleCase(t.status)}</Badge></li>)}</ul></CardContent> : <Empty title="No tasks yet" />}</Card>
        {d.pay && <Card><CardHeader><CardTitle>Pay history</CardTitle></CardHeader>{d.slips.length ? <CardContent><ul className={list}>{d.slips.map((s) => <li key={s.id}><span>{fmtMonth(s.payrollRun.month)}<span className="block text-xs text-muted-foreground">{s.payrollRun.paidAt ? "Paid" : "Not paid yet"}</span></span><span className="tabular-nums">{money(s.net, d.cur)}</span></li>)}</ul></CardContent> : <Empty title="No payslips yet" />}</Card>}
      </div>
      {edit && <div className="mt-4">{e.active ? <ActionButton action="employee.deactivate" input={{ id }} trigger="Mark as left" variant="ghost" confirm={`${e.name} won't appear in attendance or payroll any more. Their records are kept.`} confirmLabel="Mark as left" /> : <ActionButton action="employee.reactivate" input={{ id }} trigger="Bring back" />}</div>}
    </>
  );
}
