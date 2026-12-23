"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { removeConversation } from "@/server/actions";
import { useWorkspace } from "../workspace";
function Row({ c, active }: { c: { id: string; title: string }; active: boolean }) {
  const { slug } = useWorkspace(), router = useRouter(), [busy, start] = useTransition();
  return (
    <li className={cn("group flex items-center rounded-md hover:bg-muted", active && "bg-muted")}>
      <Link href={`/b/${slug}/assistant?c=${c.id}`} aria-current={active ? "page" : undefined} className="min-w-0 flex-1 truncate px-3 py-2 text-sm">{c.title}</Link>
      <Button variant="ghost" size="icon" aria-label={`Delete conversation: ${c.title}`} disabled={busy} className="size-9 text-muted-foreground" onClick={() => { if (confirm("Delete this conversation? This can't be undone.")) start(async () => { const r = await removeConversation(slug, c.id).catch(() => ({ ok: false as const, error: "We couldn't reach the server. Please try again." })); if (!r.ok) toast.error(r.error); else if (active) router.replace(`/b/${slug}/assistant`); }); }}>{busy ? <Loader2 className="animate-spin" /> : <Trash2 />}</Button>
    </li>
  );
}
export const History = ({ items, active }: { items: { id: string; title: string }[]; active?: string }) => <ul className="space-y-0.5">{items.map((c) => <Row key={c.id} c={c} active={c.id === active} />)}</ul>;
