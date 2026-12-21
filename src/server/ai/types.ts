/** Provider-neutral shapes. Nothing outside `providers/` knows which vendor is in use. */
export interface ToolCall { id: string; name: string; args: unknown }
export interface ToolResult { id: string; name: string; content: string; isError?: boolean }
export type Msg =
  | { role: "user"; text: string }
  /** `native` is the provider's own representation, replayed untouched within one turn. */
  | { role: "assistant"; text: string; toolCalls?: ToolCall[]; native?: unknown }
  | { role: "tool"; results: ToolResult[] };
export interface ToolSpec { name: string; description: string; parameters: Record<string, unknown> }
export interface GenerateRequest { system: string; messages: Msg[]; tools: ToolSpec[]; signal?: AbortSignal }
export interface GenerateResult { text: string; toolCalls: ToolCall[]; native: unknown; model: string; inputTokens: number; outputTokens: number }
export interface AiProvider { id: "anthropic" | "openai" | "gemini"; model: string; generate(r: GenerateRequest): Promise<GenerateResult> }

/** The model stopped without a usable answer. The message is safe to show. */
export class AiStopError extends Error {}
