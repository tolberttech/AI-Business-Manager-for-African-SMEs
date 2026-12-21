import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { AiStopError, type AiProvider, type Msg } from "../types";

type P = Anthropic.Beta.Messages.BetaMessageParam;

function toNative(m: Msg): P {
  if (m.role === "user") return { role: "user", content: m.text };
  if (m.role === "assistant") return { role: "assistant", content: (m.native as P["content"]) ?? m.text };
  return { role: "user", content: m.results.map((r) => ({ type: "tool_result" as const, tool_use_id: r.id, content: r.content, is_error: r.isError })) };
}

export function anthropicProvider(apiKey: string, model = "claude-opus-5-6"): AiProvider {
  const client = new Anthropic({ apiKey, timeout: 120_000 });
  return {
    id: "anthropic", model,
    async generate(r) {
      const res = await client.beta.messages.create(
        {
          model, max_tokens: 16_000, system: r.system,
          cache_control: { type: "ephemeral" },
          output_config: { effort: "medium" },
          // If a safety classifier declines a request, retry it on the recommended fallback model.
          betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
          messages: r.messages.map(toNative),
          tools: r.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters as Anthropic.Beta.Messages.BetaTool.InputSchema })),
        },
        { signal: r.signal },
      );
      if (res.stop_reason === "refusal") throw new AiStopError("The assistant can't help with that request.");
      if (res.stop_reason === "max_tokens") throw new AiStopError("The answer was too long. Please ask for something shorter.");
      const text = res.content.flatMap((b) => (b.type === "text" ? b.text : [])).join("");
      // Tool calls are only complete when this is the reason the model stopped.
      const toolCalls = res.stop_reason === "tool_use" ? res.content.flatMap((b) => (b.type === "tool_use" ? { id: b.id, name: b.name, args: b.input } : [])) : [];
      const u = res.usage;
      return { text, toolCalls, native: res.content, model: res.model, inputTokens: u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0), outputTokens: u.output_tokens };
    },
  };
}
