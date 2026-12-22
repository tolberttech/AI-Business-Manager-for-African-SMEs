"use client";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { useMutate } from "./workspace";
const S = [["PRESENT", "Present"], ["LATE", "Late"], ["ABSENT", "Absent"], ["ON_LEAVE", "Leave"]] as const;
export function AttendanceForm({ date, staff, readOnly }: { date: string; staff: { id: string; name: string; status: string | null }[]; readOnly: boolean }) {
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(staff.map((s) => [s.id, s.status ?? ""])));
  const { pending, run } = useMutate();
  const marked = Object.entries(v).filter(([, s]) => s);
  return (
    <Card>
      <ul className="divide-y">{staff.map((s) => (
        <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
          <span id={`n-${s.id}`} className="font-medium">{s.name}</span>
          <div role="radiogroup" aria-labelledby={`n-${s.id}`} className="flex rounded-md border p-0.5">
            {S.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={v[s.id] === k} disabled={readOnly} onClick={() => setV((x) => ({ ...x, [s.id]: k }))} className={cn("min-h-9 rounded px-3 text-sm text-muted-foreground", v[s.id] === k && "bg-primary font-medium text-primary-foreground")}>{l}</button>)}
          </div>
        </li>
      ))}</ul>
      {!readOnly && <div className="flex flex-wrap items-center justify-between gap-3 border-t p-4"><Button variant="ghost" onClick={() => setV((x) => Object.fromEntries(Object.entries(x).map(([k, s]) => [k, s || "PRESENT"])))}>Mark the rest present</Button><Button disabled={pending || !marked.length} onClick={() => run("attendance.mark", { date, entries: marked.map(([employeeId, status]) => ({ employeeId, status })) })}>{pending && <Loader2 className="animate-spin" />}Save attendance</Button></div>}
    </Card>
  );
}
