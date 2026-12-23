"use client";
import { useRef, useTransition } from "react";
import { Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { MAX_UPLOAD, TOO_BIG } from "@/lib/upload";
import { uploadFile } from "@/server/actions";
import { useWorkspace } from "./workspace";
export function LogoUpload({ url }: { url: string | null }) {
  const { slug } = useWorkspace(), input = useRef<HTMLInputElement>(null), [busy, start] = useTransition();
  return (
    <div className="flex items-center gap-4">
      {/* eslint-disable-next-line @next/next/no-img-element -- private file behind authentication */}
      {url ? <img src={url} alt="Current logo" className="size-16 rounded-lg border bg-white object-contain p-1" /> : <div className="grid size-16 place-items-center rounded-lg border border-dashed text-xs text-muted-foreground">No logo</div>}
      <input ref={input} type="file" accept="image/png,image/jpeg" className="sr-only" aria-label="Logo file" tabIndex={-1} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (!f) return; if (f.size > MAX_UPLOAD) { toast.error(TOO_BIG); return; } const fd = new FormData(); fd.set("file", f); fd.set("purpose", "logo"); start(async () => { const r = await uploadFile(slug, fd).catch(() => ({ ok: false as const, error: "The upload failed. Please try again." })); if (r.ok) toast.success("Logo saved"); else toast.error(r.error); }); }} />
      <div><Button variant="outline" disabled={busy} onClick={() => input.current?.click()}>{busy ? <Loader2 className="animate-spin" /> : <Upload />}{url ? "Change logo" : "Upload logo"}</Button><p className="mt-1.5 text-xs text-muted-foreground">PNG or JPEG, up to 4 MB. Shown on invoices.</p></div>
    </div>
  );
}
