import "server-only";
import { randomUUID } from "node:crypto";
import { GoogleGenAI, type Content } from "@google/genai";
import { AiStopError, type AiProvider, type Msg } from "../types";

function toNative(m: Msg): Content {
  if (m.role === "user") return { role: "user", parts: [{ text: m.text }] };
  if (m.role === "assistant") return (m.native as Content | undefined) ?? { role: "model", parts: [{ text: m.text }] };
  return { role: "user", parts: m.results.map((r) => ({ functionResponse: { ...(r.id.startsWith("local-") ? {} : { id: r.id }), name: r.name, response: r.isError ? { error: r.content } : { output: r.content } } })) };
}

export function geminiProvider(apiKey: string, model: string): AiProvider {
  const client = new GoogleGenAI({ apiKey, httpOptions: { timeout: 120_000 } });
  return {
    id: "gemini", model,
    async generate(r) {
      const res = await client.models.generateContent({
        model, contents: r.messages.map(toNative),
        config: {
          systemInstruction: r.system, maxOutputTokens: 16_000, abortSignal: r.signal,
          tools: [{ functionDeclarations: r.tools.map((t) => ({ name: t.name, description: t.description, parametersJsonSchema: t.parameters })) }],
        },
      });
      const c = res.candidates?.[0];
      if (!c?.content?.parts?.length) throw new AiStopError(c?.finishReason === "MAX_TOKENS" ? "The answer was too long. Please ask for something shorter." : "The assistant can't help with that request.");
      if (c.finishReason === "MAX_TOKENS") throw new AiStopError("The answer was too long. Please ask for something shorter.");
      const toolCalls = c.content.parts.flatMap((p) => (p.functionCall ? { id: p.functionCall.id ?? `local-${randomUUID()}`, name: p.functionCall.name ?? "", args: p.functionCall.args ?? {} } : []));
      const text = c.content.parts.flatMap((p) => (p.text && !p.thought ? p.text : [])).join("");
      const u = res.usageMetadata;
      return { text, toolCalls, native: c.content, model: res.modelVersion ?? model, inputTokens: u?.promptTokenCount ?? 0, outputTokens: (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0) };
    },
  };
}
