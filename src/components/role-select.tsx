"use client";
import { Select } from "@/components/ui/input";
import { titleCase } from "@/lib/format";
import { useMutate } from "./workspace";
export function RoleSelect({ id, role, options, name }: { id: string; role: string; options: string[]; name: string }) {
  const { pending, run } = useMutate();
  return <Select aria-label={`Role for ${name}`} className="h-9 w-auto" value={role} disabled={pending} onChange={(e) => run("member.role", { id, role: e.target.value })}>{options.map((o) => <option key={o} value={o}>{titleCase(o)}</option>)}</Select>;
}
