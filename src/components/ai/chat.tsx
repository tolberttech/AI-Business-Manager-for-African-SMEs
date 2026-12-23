"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUp, Check, CircleAlert, Database, Loader2, Plus, ShieldCheck, X } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { decide } from "@/server/actions";
import type { ChatAction, ChatEvent, ChatMessage } from "@/server/ai/assistant";
import { useWorkspace } from "../workspace";

const SUGGESTIONS = ["How is my business doing this month?", "Who owes me money, and how late are they?", "Which products are selling slowly?", "Write a message to win back old customers"];

function ActionCard({ action, onChange }: { action: ChatAction; onChange: (a: ChatAction) => void }) {
  const { slug } = useWorkspace();
  const router = useRouter();
  const [busy, setBusy] = useState<"yes" | "no" | null>(null);
  async function go(yes: boolean) {
    setBusy(yes ? "yes" : "no");
    const r = await decide(slug, action.id, yes).catch(() => ({ ok: false as const, error: "We couldn't reach the server. Check your records before trying again." }));
    setBusy(null);
    if (!r.ok) return void toast.error(r.error);
    onChange(r.action);
    router.refresh();
  }
  const pending = action.status === "PENDING" && !action.expired;
  return (
    <div className="rounded-lg border bg-card p-3.5 text-sm">
      <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><ShieldCheck className="size-3.5" />{pending ? "Needs your confirmation" : action.expired ? "Expired" : { EXECUTED: "Done", REJECTED: "Cancelled", FAILED: "Not done", PENDING: "" }[action.status]}</p>
      <p className="mt-1.5 font-medium break-words">{action.summary}</p>
      {action.result && <p className={cn("mt-1.5", action.status === "FAILED" ? "text-destructive" : "text-muted-foreground")}>{action.result}</p>}
      {pending && (
        <div className="mt-3 flex gap-2">
          <Button size="sm" disabled={!!busy} onClick={() => go(true)}>{busy === "yes" ? <Loader2 className="animate-spin" /> : <Check />}Confirm</Button>
          <Button size="sm" variant="outline" disabled={!!busy} onClick={() => go(false)}>{busy === "no" ? <Loader2 className="animate-spin" /> : <X />}Cancel</Button>
        </div>
      )}
    </div>
  );
}

function Bubble({ m, onAction }: { m: ChatMessage; onAction: (a: ChatAction) => void }) {
  if (m.role === "event") return null; // the action card already shows the outcome
  if (m.role === "user") return <div className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-primary px-4 py-2.5 text-sm break-words whitespace-pre-wrap text-primary-foreground">{m.content}</div>;
  return (
    <div className="space-y-3 text-sm">
      <div className="prose-chat break-words">
        <ReactMarkdown remarkPlugins={[remarkGfm]} disallowedElements={["img"]} components={{ a: ({ href, children }) => <a href={href} {...(href?.startsWith("/") ? {} : { target: "_blank", rel: "noopener noreferrer nofollow" })}>{children}</a> }}>{m.content}</ReactMarkdown>
      </div>
      {m.actions.map((a) => <ActionCard key={a.id} action={a} onChange={onAction} />)}
      {!!m.sources?.unverified.length && <p className="flex gap-2 rounded-md bg-warning-soft px-3 py-2 text-xs text-warning"><CircleAlert className="mt-px size-3.5 shrink-0" /><span>Not found directly in your records, so check before relying on it: {m.sources.unverified.join(", ")}</span></p>}
      {!!m.sources?.tools.length && <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Database className="size-3.5 shrink-0" />From your records: {m.sources.tools.join(", ")}</p>}
    </div>
  );
}

export function Chat({ initialId, initial = [], className }: { initialId?: string; initial?: ChatMessage[]; className?: string }) {
  const { slug } = useWorkspace();
  const router = useRouter();
  const [id, setId] = useState(initialId);
  const [messages, setMessages] = useState(initial);
  const [text, setText] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<{ message: string; retry: string } | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [messages, status, error]);
  useEffect(() => () => abort.current?.abort(), []);

  async function send(message: string) {
    if (!message.trim() || status) return;
    setText(""); setError(null); setStatus("Thinking");
    if (box.current) box.current.style.height = "auto";
    setMessages((m) => [...m, { id: `local-${Date.now()}`, role: "user", content: message, sources: null, actions: [] }]);
    const fail = (e: string) => { setMessages((m) => m.slice(0, -1)); setError({ message: e, retry: message }); };
    abort.current = new AbortController();
    let answered = false;
    try {
      const res = await fetch(`/b/${slug}/ai/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message, conversationId: id }), signal: abort.current.signal });
      if (!res.ok || !res.body) { fail(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "The assistant is unavailable. Please try again."); return; }
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += value;
        const lines = buf.split("\n");
        buf = lines.pop()!;
        for (const l of lines) {
          if (!l) continue;
          const e = JSON.parse(l) as ChatEvent;
          if (e.type === "conversation") setId(e.id);
          else if (e.type === "tool") setStatus(`Checking: ${e.label}`);
          else if (e.type === "message") { answered = true; setMessages((m) => [...m, e.message]); router.refresh(); }
          else { answered = true; fail(e.message); }
        }
      }
      if (!answered) fail("The connection was lost before the answer arrived. Please try again.");
    } catch (e) {
      if ((e as Error).name !== "AbortError") fail("We couldn't reach the assistant. Check your connection and try again.");
    } finally { setStatus(null); }
  }

  const onAction = (a: ChatAction) => setMessages((ms) => ms.map((m) => ({ ...m, actions: m.actions.map((x) => (x.id === a.id ? a : x)) })));

  return (
    <div className={cn("flex min-h-0 flex-1 flex-col", className)}>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-5" aria-live="polite">
        {!messages.length && !error && (
          <div className="mx-auto max-w-md pt-6">
            <h2 className="text-lg font-semibold">What do you want to know?</h2>
            <p className="mt-1 text-sm text-muted-foreground">I answer from your own records, and I ask before changing money, stock or anything permanent.</p>
            <div className="mt-5 space-y-2">{SUGGESTIONS.map((s) => <button key={s} onClick={() => send(s)} className="block w-full rounded-lg border bg-card px-4 py-3 text-left text-sm transition-colors hover:bg-muted">{s}</button>)}</div>
          </div>
        )}
        <div className="mx-auto max-w-2xl space-y-6">
          {messages.map((m) => <Bubble key={m.id} m={m} onAction={onAction} />)}
          {status && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />{status}…</p>}
          {error && <div role="alert" className="rounded-lg bg-danger-soft p-3.5 text-sm"><p>{error.message}</p><Button size="sm" variant="outline" className="mt-2.5" onClick={() => send(error.retry)}>Try again</Button></div>}
          <div ref={end} />
        </div>
      </div>
      <form className="border-t p-3 sm:p-4" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
        <div className="mx-auto flex max-w-2xl items-end gap-2 rounded-xl border border-input bg-card p-1.5 focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/30">
          <textarea ref={box} rows={1} value={text} maxLength={4000} aria-label="Message the assistant" placeholder="Ask about your business"
            className="max-h-40 min-h-9 flex-1 resize-none bg-transparent px-2.5 py-1.5 text-base outline-none md:text-sm"
            onChange={(e) => { setText(e.target.value); e.target.style.height = "auto"; e.target.style.height = `${e.target.scrollHeight}px`; }}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(text); } }} />
          <Button type="submit" size="icon" className="size-9" disabled={!text.trim() || !!status} aria-label="Send"><ArrowUp /></Button>
        </div>
      </form>
    </div>
  );
}

/** Keeps the panel's conversation while the user moves between pages. */
export function ChatPanel() {
  const { slug } = useWorkspace();
  const [key, setKey] = useState(0);
  return (
    <>
      <div className="flex h-14 shrink-0 items-center gap-1 border-b pr-20 pl-5">
        <p className="mr-auto font-semibold">Assistant</p>
        <Button variant="ghost" size="sm" onClick={() => setKey((k) => k + 1)}><Plus />New</Button>
        <Button asChild variant="ghost" size="sm"><a href={`/b/${slug}/assistant`}>History</a></Button>
      </div>
      <Chat key={key} />
    </>
  );
}
