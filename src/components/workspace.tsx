"use client";
import { createContext, useCallback, useContext, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { mutate } from "@/server/actions";
import type { MutationName } from "@/server/actions/registry";

export interface Workspace { slug: string; currency: string; name: string }
const Ctx = createContext<Workspace | null>(null);
export const WorkspaceProvider = ({ value, children }: { value: Workspace; children: React.ReactNode }) => <Ctx value={value}>{children}</Ctx>;
export function useWorkspace() {
  const w = useContext(Ctx);
  if (!w) throw new Error("useWorkspace must be used inside a workspace");
  return w;
}

export function errorToast(r: { error: string; upgrade?: boolean }, slug: string, go: (h: string) => void) {
  toast.error(r.error, r.upgrade ? { duration: 10_000, action: { label: "See plans", onClick: () => go(`/b/${slug}/settings/billing`) } } : undefined);
}

/** Runs a mutation with consistent pending, success and error feedback. */
export function useMutate() {
  const { slug } = useWorkspace();
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = useCallback((name: MutationName, input: unknown, o: { onOk?: () => void; onFields?: (f: Record<string, string>) => void } = {}) => {
    start(async () => {
      const r = await mutate(slug, name, input).catch(() => ({ ok: false as const, error: "We couldn't reach the server. Check your connection and try again.", fields: undefined }));
      if (!r.ok) {
        o.onFields?.(r.fields ?? {});
        return errorToast(r, slug, router.push);
      }
      if (r.message) toast.success(r.message, r.copy ? { duration: 60_000, action: { label: "Copy link", onClick: () => void navigator.clipboard.writeText(r.copy!) } } : undefined);
      o.onOk?.();
      if (r.go) router.push(r.go);
      else router.refresh();
    });
  }, [slug, router]);
  return { pending, run };
}
