"use client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { acceptInvite, newDemo } from "@/server/actions";
function Go({ run, label, busy, variant }: { run: () => ReturnType<typeof newDemo>; label: string; busy: string; variant?: "outline" }) {
  const router = useRouter(), [p, start] = useTransition();
  return <Button variant={variant} className="w-full" disabled={p} onClick={() => start(async () => { const r = await run().catch(() => ({ ok: false as const, error: "We couldn't reach the server. Please try again." })); if (r.ok) router.push(r.go); else toast.error(r.error); })}>{p && <Loader2 className="animate-spin" />}{p ? busy : label}</Button>;
}
export const DemoButton = () => <Go run={newDemo} label="Open a demo workspace" busy="Preparing sample data" variant="outline" />;
export const AcceptButton = ({ token, name }: { token: string; name: string }) => <Go run={() => acceptInvite(token)} label={`Join ${name}`} busy="Joining" />;
