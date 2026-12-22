import { chat, ChatInput, type ChatEvent } from "@/server/ai/assistant";
import { APP_URL } from "@/server/env";
import { AppError } from "@/server/errors";
import { handle } from "@/server/http";
import { reportError } from "@/server/log";
import { authenticate } from "@/server/session";

export const maxDuration = 300;

/** Streams progress and the answer as one JSON object per line. */
export function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  return handle(async () => {
    const origin = req.headers.get("origin");
    if (origin && origin !== new URL(APP_URL).origin) throw new AppError("This request came from another site.", 403, "forbidden");
    const actor = await authenticate((await params).slug);
    const parsed = ChatInput.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new AppError("Write a message of up to 4,000 characters.");
    const enc = new TextEncoder();
    return new Response(new ReadableStream({
      async start(ctl) {
        const emit = (e: ChatEvent) => { try { ctl.enqueue(enc.encode(`${JSON.stringify(e)}\n`)); } catch { /* the browser has gone */ } };
        try { await chat(actor, parsed.data, emit, req.signal); } catch (e) {
          if (!(e instanceof AppError) && !req.signal.aborted) await reportError(e, { source: "ai" });
          emit({ type: "error", message: e instanceof AppError ? e.message : "The assistant couldn't answer. Your message wasn't counted. Please try again." });
        }
        try { ctl.close(); } catch { /* already closed */ }
      },
    }), { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" } });
  });
}
