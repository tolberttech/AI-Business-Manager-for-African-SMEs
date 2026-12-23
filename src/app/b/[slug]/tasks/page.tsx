import type { Metadata } from "next";
import { Plus } from "lucide-react";
import { Empty, PageHeader } from "@/components/bits";
import { ActionButton, FormDialog } from "@/components/form-dialog";
import { Card } from "@/components/ui/card";
import { fmtDate } from "@/lib/format";
import { can } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { employeeOpts } from "@/server/options";
import { orNotFound } from "@/server/page";
import { listTasks } from "@/server/services/people";
import { pageCtx } from "@/server/session";

export const metadata: Metadata = { title: "Tasks" };
const COLS = [["TODO", "To do"], ["IN_PROGRESS", "In progress"], ["DONE", "Done"]] as const;
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const d = await orNotFound(pageCtx(slug, async (c) => ({ rows: await listTasks(c), staff: can(c.role, "tasks.manage") ? await employeeOpts(c) : [], manage: can(c.role, "tasks.manage"), today: c.today })));
  return (
    <>
      <PageHeader title="Tasks" description={d.manage ? undefined : "Tasks assigned to you."}>{d.manage && <FormDialog title="Add task" trigger={<><Plus />Add task</>} action="task.create" fields={[{ name: "title", label: "Task", required: true }, { name: "employeeId", label: "Assigned to", type: "select", half: true, options: d.staff }, { name: "dueDate", label: "Due", type: "date", half: true }, { name: "description", label: "Details", type: "textarea" }]} />}</PageHeader>
      {!d.rows.length ? <Card><Empty title="No tasks yet">{d.manage ? "Add a task and assign it to someone on your team." : "Tasks your manager gives you will appear here."}</Empty></Card> : (
        <div className="grid items-start gap-4 lg:grid-cols-3">{COLS.map(([s, label]) => { const rows = d.rows.filter((t) => t.status === s); return (
          <section key={s} aria-labelledby={s}><h2 id={s} className="mb-2 text-sm font-semibold">{label} <span className="font-normal text-muted-foreground">{rows.length}</span></h2>
            <Card>{!rows.length ? <p className="p-5 text-sm text-muted-foreground">Nothing here.</p> : <ul className="divide-y">{rows.map((t) => <li key={t.id} className="p-4 text-sm"><p className="font-medium break-words">{t.title}</p>{t.description && <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{t.description}</p>}<p className={cn("mt-1.5 text-xs text-muted-foreground", s !== "DONE" && t.dueDate && t.dueDate < d.today && "text-destructive")}>{t.employee?.name ?? "Unassigned"}{t.dueDate && `, due ${fmtDate(t.dueDate)}`}</p>
              <div className="mt-3 flex flex-wrap gap-2">{s === "TODO" && <ActionButton action="task.status" input={{ id: t.id, status: "IN_PROGRESS" }} trigger="Start" />}{s !== "DONE" ? <ActionButton action="task.status" input={{ id: t.id, status: "DONE" }} trigger="Mark done" /> : <ActionButton action="task.status" input={{ id: t.id, status: "TODO" }} trigger="Reopen" variant="ghost" />}{d.manage && <ActionButton action="task.delete" input={{ id: t.id }} trigger="Delete" variant="ghost" confirm={`“${t.title}” will be deleted permanently.`} confirmLabel="Delete task" />}</div></li>)}</ul>}</Card></section>); })}</div>)}
    </>
  );
}
