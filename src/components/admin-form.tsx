"use client";
import { useId, useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Input, Label, Select } from "@/components/ui/input";
import { adminAction, type AdminAction } from "@/server/actions/admin";
export interface AdminField { name: string; label: string; type?: string; options?: { value: string; label: string }[]; value?: string; step?: string }
export function AdminForm({ action, title, description, trigger, fields, hidden = {}, submit = "Save", variant = "outline" }: { action: AdminAction; title: string; description?: string; trigger: string; fields: AdminField[]; hidden?: Record<string, string>; submit?: string; variant?: "outline" | "default" | "ghost" }) {
  const [open, setOpen] = useState(false), [busy, start] = useTransition(), id = useId();
  return (
    <Dialog open={open} onOpenChange={setOpen}><DialogTrigger asChild><Button variant={variant} size="sm">{trigger}</Button></DialogTrigger><DialogContent title={title} description={description}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); const d = { ...hidden, ...Object.fromEntries(new FormData(e.currentTarget)) }; start(async () => { const r = await adminAction(action, d).catch(() => ({ ok: false, message: "We couldn't reach the server. Please try again." })); if (r.ok) { toast.success(r.message); setOpen(false); } else toast.error(r.message); }); }}>
        {fields.map((f) => <div key={f.name} className="space-y-1.5"><Label htmlFor={id + f.name}>{f.label}</Label>{f.options ? <Select id={id + f.name} name={f.name} defaultValue={f.value} required>{f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Select> : <Input id={id + f.name} name={f.name} type={f.type ?? "text"} step={f.step} defaultValue={f.value} required />}</div>)}
        <Button type="submit" className="w-full" disabled={busy}>{busy && <Loader2 className="animate-spin" />}{submit}</Button>
      </form></DialogContent></Dialog>
  );
}
