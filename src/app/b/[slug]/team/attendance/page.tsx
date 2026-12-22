import type { Metadata } from "next";
import { AttendanceForm } from "@/components/attendance-form";
import { Empty, PageHeader, UpgradeWall } from "@/components/bits";
import { TeamTabs } from "@/components/section-tabs";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { parseDate } from "@/lib/dates";
import { fmtDate, isoDate } from "@/lib/format";
import { can, hasFeature } from "@/lib/permissions";
import { requirePermission } from "@/server/context";
import { orNotFound } from "@/server/page";
import { pageCtx } from "@/server/session";

export const metadata: Metadata = { title: "Attendance" };
export default async function Page({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ date?: string }> }) {
  const { slug } = await params, sp = await searchParams;
  const d = await orNotFound(pageCtx(slug, async (c) => {
    requirePermission(c, "hr.view");
    const asked = /^\d{4}-\d{2}-\d{2}$/.test(sp.date ?? "") ? parseDate(sp.date!) : c.today;
    const date = Number.isNaN(asked.getTime()) || asked > c.today ? c.today : asked;
    const staff = await c.db.employee.findMany({ where: { active: true, startDate: { lte: date } }, include: { attendance: { where: { date } } }, orderBy: { name: "asc" } });
    return { date, today: isoDate(c.today), staff: staff.map((s) => ({ id: s.id, name: s.name, status: s.attendance[0]?.status ?? null })), ok: hasFeature(c.plan, "hr"), role: c.role };
  }));
  const key = isoDate(d.date);
  return (
    <>
      <PageHeader title="Attendance" description={fmtDate(d.date)}><form className="flex gap-2"><Input type="date" name="date" aria-label="Date" defaultValue={key} max={d.today} /><Button variant="outline">Show</Button></form></PageHeader>
      <TeamTabs slug={slug} active="attendance" />
      {!d.ok ? <UpgradeWall feature="hr" slug={slug} canBill={can(d.role, "billing.manage")} /> : !d.staff.length ? <Card><Empty title="No employees on this date">Add employees first, then mark who came to work.</Empty></Card> : <AttendanceForm key={key} date={key} staff={d.staff} readOnly={!can(d.role, "hr.manage")} />}
    </>
  );
}
