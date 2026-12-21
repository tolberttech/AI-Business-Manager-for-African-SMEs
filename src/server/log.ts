import "server-only";
import { systemDb } from "./db";

type Fields = Record<string, unknown>;

export function log(level: "info" | "warn" | "error", message: string, fields: Fields = {}) {
  console[level](JSON.stringify({ level, message, time: new Date().toISOString(), ...fields }));
}

/** Records an unexpected error: structured log, admin error list and optional webhook. Never throws. */
export async function reportError(err: unknown, context: Fields = {}) {
  const e = err instanceof Error ? err : new Error(String(err));
  log("error", e.message, { stack: e.stack, ...context });
  try {
    await systemDb.errorEvent.create({ data: { message: e.message.slice(0, 2000), stack: e.stack?.slice(0, 8000), context: context as object } });
  } catch {}
  const url = process.env.ERROR_WEBHOOK_URL;
  if (url) {
    await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: `[ABM] ${e.message}`, context }),
      signal: AbortSignal.timeout(3000),
    }).catch(() => {});
  }
}
