import "server-only";
import { AppError } from "../errors";
import { anthropicProvider } from "./providers/anthropic";
import { geminiProvider } from "./providers/gemini";
import { openaiProvider } from "./providers/openai";
import type { AiProvider } from "./types";

const e = process.env;
const factories: Record<AiProvider["id"], () => AiProvider | null> = {
  anthropic: () => (e.ANTHROPIC_API_KEY ? anthropicProvider(e.ANTHROPIC_API_KEY, e.ANTHROPIC_MODEL || undefined) : null),
  openai: () => (e.OPENAI_API_KEY ? openaiProvider(e.OPENAI_API_KEY, e.OPENAI_MODEL || "gpt-6.2-sol") : null),
  gemini: () => (e.GEMINI_API_KEY ? geminiProvider(e.GEMINI_API_KEY, e.GEMINI_MODEL || "gemini-3.8-flash") : null),
};

/** AI_PROVIDER wins; otherwise the first provider with a key. */
export function getProvider(): AiProvider {
  const chosen = e.AI_PROVIDER as AiProvider["id"] | undefined;
  const p = chosen ? factories[chosen]?.() : (factories.anthropic() ?? factories.openai() ?? factories.gemini());
  if (!p) throw new AppError("The AI assistant is not set up yet. The platform administrator needs to add an AI provider key.", 503);
  return p;
}
export const aiConfigured = () => { try { getProvider(); return true; } catch { return false; } };
