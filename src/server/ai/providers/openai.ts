import "server-only";
import OpenAI from "openai";
import { AiStopError, type AiProvider, type Msg } from "../types";

type Item = OpenAI.Responses.ResponseInputItem;

function toNative(m: Msg): Item[] {
  if (m.role === "user") return [{ role: "user", content: m.text }];
  if (m.role === "assistant") return (m.native as Item[] | undefined) ?? [{ role: "assistant", content: m.text }];
  return m.results.map((r) => ({ type: "function_call_output" as const, call_id: r.id, output: r.content }));
}
const parse = (s: string): unknown => { try { return JSON.parse(s); } catch { return { INVALID_JSON: s }; } };

export function openaiProvider(apiKey: string, model: string): AiProvider {
  const client = new OpenAI({ apiKey, timeout: 120_000 });
  return {
    id: "openai", model,
    async generate(r) {
      const res = await client.responses.create(
        {
          model, instructions: r.system, input: r.messages.flatMap(toNative), max_output_tokens: 16_000,
          store: false, include: ["reasoning.encrypted_content"], // keep business data out of provider-side storage
          tools: r.tools.map((t) => ({ type: "function" as const, name: t.name, description: t.description, parameters: t.parameters, strict: false })),
        },
        { signal: r.signal },
      );
      if (res.status === "incomplete") throw new AiStopError(res.incomplete_details?.reason === "content_filter" ? "The assistant can't help with that request." : "The answer was too long. Please ask for something shorter.");
      if (res.status !== "completed") throw new Error(`OpenAI response ${res.status}: ${res.error?.message ?? "no details"}`);
      const toolCalls = res.output.flatMap((o) => (o.type === "function_call" ? { id: o.call_id, name: o.name, args: parse(o.arguments) } : []));
      return { text: res.output_text, toolCalls, native: res.output, model: res.model, inputTokens: res.usage?.input_tokens ?? 0, outputTokens: res.usage?.output_tokens ?? 0 };
    },
  };
}
