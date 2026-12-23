import type { Metadata } from "next";
import { Plus } from "lucide-react";
import { Empty, PageHeader, UpgradeWall } from "@/components/bits";
import { ActionButton, FormDialog } from "@/components/form-dialog";
import { TeamTabs } from "@/components/section-tabs";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { daysBetween } from "@/lib/dates";
import { fmtDate, isoDate, titleCase } from "@/lib/format";
import { can, hasFeature } from "@/lib/permissions";
import { requirePermission } from "@/server/context";
import { employeeOpts } from "@/server/options";
import { orNotFound } from "@/server/page";
import { pageCtx } from "@/server/session";

export const metadata: Metadata = { title: "Leave" };
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const d = await orNotFound(pageCtx(slug, async (c) => { requirePermission(c, "hr.view"); return { rows: await c.db.leaveRequest.findMany({ include: { employee: true }, orderBy: [{ status: "asc" }, { startDate: "desc" }], take: 200 }), staff: await employeeOpts(c), today: isoDate(c.today), role: c.role, ok: hasFeature(c.plan, "hr") }; }));
  const edit = can(d.role, "hr.manage") && d.ok;
  return (
    <>
      <PageHeader title="Leave">{edit && d.staff.length > 0 && <FormDialog title="Add leave request" trigger={<><Plus />Add request</>} action="leave.request" fields={[{ name: "employeeId", label: "Employee", type: "select", required: true, options: d.staff }, { name: "type", label: "Type", type: "select", required: true, options: ["Annual", "Sick", "Maternity", "Paternity", "Unpaid", "Other"].map((x) => ({ value: x, label: x })) }, { name: "startDate", label: "First day", type: "date", required: true, half: true, defaultValue: d.today }, { name: "endDate", label: "Last day", type: "date", required: true, half: true, defaultValue: d.today }, { name: "reason", label: "Reason", type: "textarea" }]} />}</PageHeader>
      <TeamTabs slug={slug} active="leave" />
      {!d.ok && !d.rows.length ? <UpgradeWall feature="hr" slug={slug} canBill={can(d.role, "billing.manage")} /> : <Card>{!d.rows.length ? <Empty title="No leave requests" /> : <Table><THead><TR><TH>Employee</TH><TH>Dates</TH><TH num>Days</TH><TH>Status</TH><TH /></TR></THead><TBody>{d.rows.map((l) => <TR key={l.id}><TD><span className="font-medium">{l.employee.name}</span><span className="block text-xs text-muted-foreground">{l.type}{l.reason && `: ${l.reason}`}</span></TD><TD>{fmtDate(l.startDate)} to {fmtDate(l.endDate)}</TD><TD num>{daysBetween(l.startDate, l.endDate) + 1}</TD><TD><Badge variant={l.status === "APPROVED" ? "success" : l.status === "REJECTED" ? "outline" : "warning"}>{titleCase(l.status)}</Badge></TD><TD num>{edit && l.status === "PENDING" && <span className="inline-flex gap-1"><ActionButton action="leave.approve" input={{ id: l.id }} trigger="Approve" /><ActionButton action="leave.reject" input={{ id: l.id }} trigger="Reject" variant="ghost" /></span>}</TD></TR>)}</TBody></Table>}</Card>}
    </>
  );
}
