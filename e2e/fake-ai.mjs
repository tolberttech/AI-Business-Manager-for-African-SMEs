// A scripted stand-in for the AI provider, so tests cover the whole path without a key.
import http from "node:http";
const text = (t) => ({ content: [{ type: "text", text: t }], stop_reason: "end_turn" });
const callTools = (...calls) => ({ content: calls.map(([name, input], i) => ({ type: "tool_use", id: `t${i}_${Math.random().toString(36).slice(2)}`, name, input })), stop_reason: "tool_use" });
function reply(messages) {
  const last = messages.at(-1), blocks = Array.isArray(last.content) ? last.content : [];
  const results = blocks.filter((b) => b.type === "tool_result");
  if (results.length) {
    const names = messages.at(-2).content.filter((b) => b.type === "tool_use").map((b) => b.name);
    const out = Object.fromEntries(names.map((n, i) => { const c = results[i].content, s = typeof c === "string" ? c : c.map((x) => x.text).join(""); try { return [n, JSON.parse(s)]; } catch { return [n, s]; } }));
    if (out.get_accounts && out.list_categories) {
      const accounts = Array.isArray(out.get_accounts) ? out.get_accounts : out.get_accounts.accounts;
      return callTools(["record_income_or_expense", { kind: "EXPENSE", accountId: accounts[0].id, categoryId: out.list_categories.find((c) => c.name === "Transport" || c.type === "EXPENSE").id, amount: 25, date: new Date().toISOString().slice(0, 10), description: "Taxi to the market" }]);
    }
    if (out.record_income_or_expense) return text("I've prepared the expense. Please confirm it.");
    return text(`Here is what your records say: ${JSON.stringify(out).slice(0, 400)}`);
  }
  const q = (typeof last.content === "string" ? last.content : blocks.map((b) => b.text ?? "").join(" ")).toLowerCase();
  if (q.includes("taxi")) return callTools(["get_accounts", {}], ["list_categories", {}]);
  if (q.includes("owes")) return callTools(["get_receivables", {}]);
  if (q.includes("guess")) return text("You probably made GHS 987,654.00 last year.");
  return text("Focus on collecting what customers owe you.");
}
http.createServer((req, res) => {
  if (req.url === "/health") return res.end("ok");
  let b = ""; req.on("data", (d) => (b += d)); req.on("end", () => {
    res.setHeader("content-type", "application/json");
    try { const body = JSON.parse(b); res.end(JSON.stringify({ id: "msg", type: "message", role: "assistant", model: body.model, usage: { input_tokens: 10, output_tokens: 5 }, ...reply(body.messages) })); }
    catch (e) { console.error(e); res.statusCode = 500; res.end(JSON.stringify({ type: "error", error: { type: "api_error", message: String(e) } })); }
  });
}).listen(3199);
