import "server-only";
import { AppError } from "./errors";
import { reportError } from "./log";

/** Runs a route handler, turning expected failures into JSON and hiding the details of unexpected ones. */
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try { return await fn(); } catch (e) {
    if (e instanceof AppError) return Response.json({ error: e.message, upgrade: e.code === "plan_limit" || undefined }, { status: e.status });
    if (typeof (e as { digest?: string } | null)?.digest === "string") throw e;
    await reportError(e, { source: "route" });
    return Response.json({ error: "Something went wrong on our side. Please try again." }, { status: 500 });
  }
}

const slugify = (s: string) => s.replace(/[^\p{L}\p{N}._-]+/gu, "-").replace(/^-+|-+$/g, "") || "file";
/** Private downloads are never cached by shared caches, and the type is never guessed by the browser. */
export const fileResponse = (body: Buffer, name: string, type: string, inline = false) =>
  new Response(new Uint8Array(body), { headers: { "content-type": type, "content-disposition": `${inline ? "inline" : "attachment"}; filename="${slugify(name).replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(slugify(name))}`, "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
