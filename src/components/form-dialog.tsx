"use client";
import { useId, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { MAX_UPLOAD, TOO_BIG } from "@/lib/upload";
import { Button, type buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { uploadFile } from "@/server/actions";
import type { MutationName } from "@/server/actions/registry";
import { useMutate, useWorkspace } from "./workspace";
import type { VariantProps } from "class-variance-authority";

export interface Field {
  name: string; label: string;
  type?: "text" | "number" | "money" | "date" | "month" | "select" | "textarea" | "email" | "tel" | "checkbox" | "file";
  options?: { value: string; label: string }[];
  required?: boolean; defaultValue?: string | number | boolean | null; hint?: string; placeholder?: string; half?: boolean;
  /** Only shown, and only submitted, when another field has one of these values. */
  when?: { field: string; in: string[] };
}
export interface FormProps { action: MutationName; fields: Field[]; hidden?: Record<string, unknown>; submit?: string; onDone?: () => void; className?: string }

/** A form described by data. The server validates; its messages appear beside each field. */
export function ActionForm({ action, fields, hidden, submit = "Save", onDone, className }: FormProps) {
  const id = useId();
  const { slug } = useWorkspace();
  const { pending, run } = useMutate();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [uploading, setUploading] = useState(false);
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(fields.map((f) => [f.name, String(f.defaultValue ?? (f.type === "select" && f.required ? (f.options?.[0]?.value ?? "") : ""))])));
  const visible = fields.filter((f) => !f.when || f.when.in.includes(values[f.when.field] ?? ""));
  const busy = pending || uploading;

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data: Record<string, unknown> = { ...hidden };
    for (const f of visible) {
      if (f.type === "file") {
        const file = (form.elements.namedItem(f.name) as HTMLInputElement).files?.[0];
        if (!file) continue;
        if (file.size > MAX_UPLOAD) return void toast.error(TOO_BIG);
        setUploading(true);
        const fd = new FormData();
        fd.set("file", file);
        const r = await uploadFile(slug, fd).catch(() => ({ ok: false as const, error: "The upload failed. Please try again." }));
        setUploading(false);
        if (!r.ok) return void toast.error(r.error);
        data[f.name] = r.id;
      } else if (f.type === "checkbox") data[f.name] = values[f.name] === "true";
      else if (values[f.name]?.trim()) data[f.name] = values[f.name]; // empty optional fields are left out
    }
    setErrors({});
    run(action, data, { onOk: onDone, onFields: setErrors });
  }

  return (
    <form onSubmit={onSubmit} className={cn("grid grid-cols-2 gap-x-3 gap-y-4", className)}>
      {visible.map((f) => {
        const fid = `${id}-${f.name}`;
        const err = errors[f.name];
        const common = { id: fid, name: f.name, required: f.required, "aria-invalid": !!err, "aria-describedby": err || f.hint ? `${fid}-d` : undefined, placeholder: f.placeholder };
        const bind = { value: values[f.name] ?? "", onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setValues((v) => ({ ...v, [f.name]: e.target.value })) };
        if (f.type === "checkbox")
          return (
            <label key={f.name} className="col-span-2 flex cursor-pointer items-start gap-3 py-1 text-sm">
              <input type="checkbox" className="mt-0.5 size-5 accent-primary" checked={values[f.name] === "true"} onChange={(e) => setValues((v) => ({ ...v, [f.name]: String(e.target.checked) }))} />
              <span><span className="font-medium">{f.label}</span>{f.hint && <span className="block text-muted-foreground">{f.hint}</span>}</span>
            </label>
          );
        return (
          <div key={f.name} className={cn("space-y-1.5", f.half ? "col-span-2 min-[420px]:col-span-1" : "col-span-2")}>
            <Label htmlFor={fid}>{f.label}{!f.required && <span className="font-normal text-muted-foreground"> (optional)</span>}</Label>
            {f.type === "select" ? (
              <Select {...common} {...bind}>
                {!f.required && <option value="">None</option>}
                {f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </Select>
            ) : f.type === "textarea" ? <Textarea {...common} {...bind} rows={3} />
            : f.type === "file" ? <Input {...common} type="file" accept="image/png,image/jpeg,application/pdf" />
            : <Input {...common} {...bind} type={f.type === "money" ? "number" : (f.type ?? "text")} {...(f.type === "money" ? { step: "0.01", min: 0, inputMode: "decimal" as const } : f.type === "number" ? { step: "any", inputMode: "decimal" as const } : {})} />}
            {(err || f.hint) && <p id={`${fid}-d`} className={cn("text-xs", err ? "text-destructive" : "text-muted-foreground")}>{err ?? f.hint}</p>}
          </div>
        );
      })}
      <div className="col-span-2 mt-1 flex justify-end">
        <Button type="submit" disabled={busy} className="w-full sm:w-auto">{busy && <Loader2 className="animate-spin" />}{submit}</Button>
      </div>
    </form>
  );
}

type Trigger = { trigger: React.ReactNode; variant?: VariantProps<typeof buttonVariants>["variant"]; size?: VariantProps<typeof buttonVariants>["size"]; triggerLabel?: string };
export function FormDialog({ title, description, trigger, variant, size, triggerLabel, ...form }: Omit<FormProps, "onDone"> & Trigger & { title: string; description?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant={variant} size={size} aria-label={triggerLabel}>{trigger}</Button></DialogTrigger>
      <DialogContent title={title} description={description}><ActionForm {...form} onDone={() => setOpen(false)} /></DialogContent>
    </Dialog>
  );
}

/** A button that runs a mutation, asking first when `confirm` is given. */
export function ActionButton({ action, input, confirm, confirmLabel = "Confirm", trigger, variant = "outline", size = "sm", triggerLabel }: Trigger & { action: MutationName; input: unknown; confirm?: string; confirmLabel?: string }) {
  const [open, setOpen] = useState(false);
  const { pending, run } = useMutate();
  const button = <Button variant={variant} size={size} disabled={pending} aria-label={triggerLabel} onClick={confirm ? undefined : () => run(action, input)}>{pending && !confirm ? <Loader2 className="animate-spin" /> : null}{trigger}</Button>;
  if (!confirm) return button;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{button}</DialogTrigger>
      <DialogContent title="Are you sure?" description={confirm}>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={() => setOpen(false)}>Keep it</Button>
          <Button variant={variant === "destructive" ? "destructive" : "default"} disabled={pending} onClick={() => run(action, input, { onOk: () => setOpen(false) })}>{pending && <Loader2 className="animate-spin" />}{confirmLabel}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
