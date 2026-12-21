import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { systemDb } from "@/server/db";
import { chat, decideAction, getConversation, type ChatEvent } from "@/server/ai/assistant";
import { TOOLS, toolSpecs } from "@/server/ai/tools";
import type { AiProvider, GenerateRequest, GenerateResult, ToolCall } from "@/server/ai/types";
import * as fin from "@/server/services/finance";
import { day, iso, makeBusiness, makeUser } from "./helpers";

/** Plays a script in place of a model. Everything else is the real code path. */
function scripted(...steps: ((r: GenerateRequest) => { text?: string; calls?: Omit<ToolCall, "id">[] })[]) {
  const seen: GenerateRequest[] = [];
  let n = 0;
  const provider: AiProvider = {
    id: "anthropic", model: "scripted",
    async generate(r): Promise<GenerateResult> {
      seen.push(structuredClone({ ...r, signal: undefined }));
      const s = steps[Math.min(n++, steps.length - 1)]!(r);
      return { text: s.text ?? "", toolCalls: (s.calls ?? []).map((c, i) => ({ ...c, id: `c${n}_${i}` })), native: undefined, model: "scripted", inputTokens: 10, outputTokens: 5 };
    },
  };
  return { provider, seen };
}
async function say(b: Awaited<ReturnType<typeof makeBusiness>>, p: AiProvider, message: string, conversationId?: string, role = b.actor.role) {
  const ev: ChatEvent[] = [];
  await chat({ ...b.actor, role }, { message, conversationId }, (e) => ev.push(e), undefined, p);
  const m = ev.find((e) => e.type === "message");
  const conv = ev.find((e) => e.type === "conversation");
  return { ev, msg: m?.type === "message" ? m.message : null, conv: conv?.type === "conversation" ? conv.id : "", err: ev.find((e) => e.type === "error") };
}
const lastTool = (r: GenerateRequest) => { const m = r.messages.at(-1)!; if (m.role !== "tool") throw new Error("expected tool results"); return m.results; };
const usage = async (id: string) => (await systemDb.usageCounter.findFirst({ where: { businessId: id } }))?.value ?? 0;

describe("assistant", () => {
  it("answers from real records and flags figures that aren't in them", async () => {
    const b = await makeBusiness(); const cat = await b.cat("Sales");
    await b.as((c) => fin.recordTransaction(c, { kind: "INCOME", accountId: b.cash.id, amount: 1234.5, date: day(), categoryId: cat.id, description: "x" }));
    const s = scripted(() => ({ calls: [{ name: "get_accounts", args: {} }] }), (r) => { expect(lastTool(r)[0]!.content).toContain("1234.5"); return { text: "You have GHS 1,234.50 and GHS 9,999.00 in secret." }; });
    const r = await say(b, s.provider, "How much cash?");
    expect(r.msg?.sources).toEqual({ tools: ["Account balances"], unverified: ["GHS 9,999.00"] });
    expect(s.seen[0]!.system).toContain("Business currency: GHS");
    expect(await usage(b.business.id)).toBe(1);
  });
  it("prepares sensitive actions and runs them only after confirmation, once", async () => {
    const b = await makeBusiness(); const cat = await b.cat("Sales");
    const s = scripted(() => ({ calls: [{ name: "record_income_or_expense", args: { kind: "INCOME", accountId: b.cash.id, amount: 75, date: iso(), categoryId: cat.id, description: "Haircut" } }] }), (r) => { expect(lastTool(r)[0]!.content).toContain("WAITING_FOR_USER_CONFIRMATION"); return { text: "Please confirm." }; });
    const r = await say(b, s.provider, "I earned 75");
    expect(await b.as((c) => c.db.transaction.count())).toBe(0);
    const a = r.msg!.actions[0]!;
    expect(a).toMatchObject({ status: "PENDING" }); expect(a.summary).toContain("GHS 75.00");
    const stranger = await makeUser();
    await expect(decideAction({ ...b.actor, userId: stranger.id }, a.id, true)).rejects.toThrow(/not found/);
    const other = await makeBusiness();
    await expect(decideAction(other.actor, a.id, true)).rejects.toThrow(/not found/);
    const d = await Promise.allSettled([1, 2, 3].map(() => decideAction(b.actor, a.id, true)));
    expect(d.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    await b.as(async (c) => {
      expect(await c.db.transaction.count()).toBe(1);
      expect((await c.db.auditLog.findFirstOrThrow({ where: { action: "income.create" } })).source).toBe("AI");
      expect((await getConversation(c, r.conv)).at(-1)!.content).toContain("confirmed");
    });
  });
  it("rejecting changes nothing, and a stale confirmation fails cleanly", async () => {
    const b = await makeBusiness(); const inc = await b.cat("Sales"), rent = await b.cat("Rent");
    const t = await b.as((c) => fin.recordTransaction(c, { kind: "INCOME", accountId: b.cash.id, amount: 100, date: day(), categoryId: inc.id, description: "x" }));
    const ask = () => say(b, scripted(() => ({ calls: [{ name: "record_income_or_expense", args: { kind: "EXPENSE", accountId: b.cash.id, amount: 80, date: iso(), categoryId: rent.id, description: "Rent" } }] }), () => ({ text: "ok" })).provider, "pay rent");
    expect((await decideAction(b.actor, (await ask()).msg!.actions[0]!.id, false)).status).toBe("REJECTED");
    const id = (await ask()).msg!.actions[0]!.id;
    await b.as((c) => fin.deleteTransaction(c, t.id)); // the money is gone before they confirm
    const f = await decideAction(b.actor, id, true);
    expect(f).toMatchObject({ status: "FAILED" }); expect(f.result).toMatch(/only has/);
    expect(await b.as((c) => c.db.transaction.count())).toBe(0);
  });
  it("tells the model at once when an action cannot work, or arguments are wrong", async () => {
    const b = await makeBusiness(); const rent = await b.cat("Rent");
    const s = scripted(
      () => ({ calls: [{ name: "record_income_or_expense", args: { kind: "EXPENSE", accountId: b.cash.id, amount: 80, date: iso(), categoryId: rent.id, description: "Rent" } }, { name: "record_income_or_expense", args: { amount: -5 } }, { name: "drop_database", args: {} }] }),
      (r) => { const [x, y, z] = lastTool(r); expect(x!.content).toMatch(/only has/); expect(y!.content).toMatch(/Invalid arguments/); expect(z!.content).toMatch(/no such tool/); return { text: "Not enough cash." }; });
    expect((await say(b, s.provider, "pay")).msg!.actions).toEqual([]);
  });
  it("gives each role only its own tools and refuses the rest", async () => {
    const b = await makeBusiness();
    const names = (role: "STAFF" | "OWNER", plan: "FREE" | "BUSINESS") => toolSpecs({ role, plan }).map((t) => t.name);
    expect(names("OWNER", "BUSINESS")).toHaveLength(TOOLS.length);
    for (const n of ["get_accounts", "get_profit_and_loss", "void_invoice", "list_employees"]) expect(names("STAFF", "BUSINESS")).not.toContain(n);
    expect(names("OWNER", "FREE")).not.toContain("list_products");
    const s = scripted(() => ({ calls: [{ name: "get_accounts", args: {} }] }), (r) => { expect(lastTool(r)[0]!.isError).toBe(true); return { text: "I can't see that." }; });
    await say(b, s.provider, "cash?", undefined, "STAFF");
    expect(s.seen).toHaveLength(2);
  });
  it("creates low-risk records directly and remembers the conversation", async () => {
    const b = await makeBusiness();
    const r = await say(b, scripted(() => ({ calls: [{ name: "create_customer", args: { name: "Abena", phone: "+233 20 000 0000" } }] }), () => ({ text: "Added Abena." })).provider, "add Abena");
    expect(await b.as((c) => c.db.customer.count())).toBe(1);
    const s = scripted(() => ({ text: "Yes." }));
    await say(b, s.provider, "did you?", r.conv);
    expect(s.seen[0]!.messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    const intruder = await makeUser();
    await expect(chat({ ...b.actor, userId: intruder.id }, { message: "x", conversationId: r.conv }, () => {}, undefined, s.provider)).rejects.toThrow(/not found/);
  });
  it("enforces the monthly limit and refunds failed messages", async () => {
    const b = await makeBusiness("FREE");
    const broken: AiProvider = { id: "openai", model: "x", generate: async () => { throw new Error("503 upstream secret-detail"); } };
    const r = await say(b, broken, "hi");
    expect(r.err).toMatchObject({ message: expect.not.stringContaining("secret-detail") }); expect(await usage(b.business.id)).toBe(0);
    await systemDb.usageCounter.updateMany({ where: { businessId: b.business.id }, data: { value: 15 } });
    await expect(say(b, scripted(() => ({ text: "x" })).provider, "hi")).rejects.toThrow(/used all 15/);
  });
});

describe("provider adapters against local HTTP servers", () => {
  let server: http.Server; let base = ""; const bodies: { url: string; headers: http.IncomingHttpHeaders; body: any }[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
  let responses: unknown[] = [];
  beforeAll(async () => {
    server = http.createServer((q, s) => { let t = ""; q.on("data", (d) => (t += d)); q.on("end", () => { bodies.push({ url: q.url!, headers: q.headers, body: JSON.parse(t) }); s.setHeader("content-type", "application/json"); s.end(JSON.stringify(responses.shift())); }); });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    process.env.ANTHROPIC_BASE_URL = base; process.env.OPENAI_BASE_URL = `${base}/v1`; process.env.GOOGLE_GEMINI_BASE_URL = base;
  });
  afterAll(() => { server.close(); });
  const tools = [{ name: "calculate", description: "d", parameters: { type: "object", properties: { expression: { type: "string" } }, required: ["expression"] } }];
  async function roundTrip(p: AiProvider, first: unknown, second: unknown) {
    bodies.length = 0; responses = [first, second];
    const messages: GenerateRequest["messages"] = [{ role: "user", text: "2+2" }];
    const a = await p.generate({ system: "SYS", messages, tools });
    expect(a.toolCalls).toMatchObject([{ name: "calculate", args: { expression: "2+2" } }]);
    messages.push({ role: "assistant", text: a.text, toolCalls: a.toolCalls, native: a.native }, { role: "tool", results: [{ id: a.toolCalls[0]!.id, name: "calculate", content: "4" }] });
    const b = await p.generate({ system: "SYS", messages, tools });
    expect(b).toMatchObject({ text: "It is 4.", toolCalls: [] });
    expect(b.inputTokens).toBeGreaterThan(0);
    return bodies;
  }
  it("Anthropic", async () => {
    const { anthropicProvider } = await import("@/server/ai/providers/anthropic");
    const msg = (content: unknown[], stop_reason: string) => ({ id: "m", type: "message", role: "assistant", model: "claude-opus-5-6", content, stop_reason, usage: { input_tokens: 5, output_tokens: 2 } });
    const thinking = { type: "thinking", thinking: "", signature: "sig" };
    const b = await roundTrip(anthropicProvider("k"), msg([thinking, { type: "tool_use", id: "t1", name: "calculate", input: { expression: "2+2" } }], "tool_use"), msg([{ type: "text", text: "It is 4." }], "end_turn"));
    expect(b[0]!.headers.authorization ?? b[0]!.headers["x-api-key"]).toMatch(/k$/);
    expect(b[1]!.body.messages[1].content[0]).toEqual(thinking); // replayed unchanged
    expect(b[1]!.body.messages[2].content[0]).toMatchObject({ type: "tool_result", tool_use_id: "t1" });
    responses = [msg([], "refusal")];
    await expect(anthropicProvider("k").generate({ system: "", messages: [{ role: "user", text: "x" }], tools: [] })).rejects.toThrow(/can't help/);
  });
  it("OpenAI", async () => {
    const { openaiProvider } = await import("@/server/ai/providers/openai");
    const res = (output: unknown[]) => ({ id: "r", object: "response", status: "completed", model: "gpt", output, usage: { input_tokens: 5, output_tokens: 2 } });
    const b = await roundTrip(openaiProvider("k", "gpt"), res([{ type: "function_call", id: "fc", call_id: "c1", name: "calculate", arguments: '{"expression":"2+2"}' }]), res([{ type: "message", id: "m", role: "assistant", content: [{ type: "output_text", text: "It is 4.", annotations: [] }] }]));
    expect(b[0]!.body).toMatchObject({ store: false, instructions: "SYS" });
    expect(b[1]!.body.input.slice(1)).toMatchObject([{ type: "function_call", call_id: "c1" }, { type: "function_call_output", call_id: "c1", output: "4" }]);
  });
  it("Gemini", async () => {
    const { geminiProvider } = await import("@/server/ai/providers/gemini");
    const res = (part: unknown) => ({ candidates: [{ content: { role: "model", parts: [part] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 2 } });
    const b = await roundTrip(geminiProvider("k", "gem"), res({ functionCall: { name: "calculate", args: { expression: "2+2" } }, thoughtSignature: "s" }), res({ text: "It is 4." }));
    expect(b[1]!.body.contents[1].parts[0].thoughtSignature).toBe("s");
    expect(b[1]!.body.contents[2].parts[0].functionResponse).toEqual({ name: "calculate", response: { output: "4" } });
  });
});
