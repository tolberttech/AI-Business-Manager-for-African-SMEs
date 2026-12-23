"use client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { newInsight } from "@/server/actions";
import { errorToast, useWorkspace } from "./workspace";
export function InsightButton({ again }: { again: boolean }) {
  const { slug } = useWorkspace();
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button variant="outline" size="sm" disabled={pending} onClick={() => start(async () => {
      const r = await newInsight(slug).catch(() => ({ ok: false as const, error: "We couldn't reach the server. Please try again." }));
      if (!r.ok) return errorToast(r, slug, router.push);
      toast.success(r.message); router.refresh();
    })}>{pending ? <Loader2 className="animate-spin" /> : <Sparkles />}{pending ? "Reviewing your records" : again ? "Refresh" : "Get recommendations"}</Button>
  );
}
