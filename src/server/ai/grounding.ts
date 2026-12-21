import { D, type Decimal } from "@/lib/money";

const NUM = /-?\d[\d,]*(?:\.\d+)?/g;
const numbers = (s: string) => (s.match(NUM) ?? []).map((x) => Number(x.replace(/,/g, ""))).filter(Number.isFinite);

/**
 * Finds money amounts in an answer that appear in none of the evidence (tool results and
 * the conversation). They may be legitimate sums, so they are flagged, not removed.
 */
export function unverifiedFigures(answer: string, evidence: string[], currencies: string[]): string[] {
  const codes = currencies.join("|");
  const money = new RegExp(`(?:(?:${codes}|[$₦₵€£])\\s?(-?\\d[\\d,]*(?:\\.\\d+)?)\\s?([kKmM]\\b)?)|(?:(-?\\d[\\d,]*(?:\\.\\d+)?)\\s?(?:${codes})\\b)`, "g");
  const known = evidence.flatMap(numbers).map(Math.abs);
  const out = new Set<string>();
  for (const m of answer.matchAll(money)) {
    const scale = /k/i.test(m[2] ?? "") ? 1e3 : /m/i.test(m[2] ?? "") ? 1e6 : 1;
    const raw = (m[1] ?? m[3])!;
    const v = Math.abs(Number(raw.replace(/,/g, ""))) * scale;
    // Rounding "12,345.67" to "12,346" or "12.3k" still counts as the recorded figure.
    const decimals = raw.split(".")[1]?.length ?? 0;
    const tolerance = scale > 1 ? scale / 10 ** decimals / 2 + 1e-6 : decimals === 0 ? 0.5 : 0.005;
    if (v !== 0 && !known.some((k) => Math.abs(k - v) <= tolerance)) out.add(m[0].trim());
  }
  return [...out];
}

/** Exact decimal arithmetic for the `calculate` tool: + - * / and parentheses only. */
export function evaluate(expr: string): Decimal {
  const tokens = expr.replace(/,/g, "").match(/\d+(?:\.\d+)?|[-+*/()]|\S/g) ?? [];
  let i = 0;
  const fail = () => new Error("Use only numbers, + - * / and parentheses.");
  const factor = (): Decimal => {
    const t = tokens[i++];
    if (t === "-") return factor().neg();
    if (t === "(") { const v = sum(); if (tokens[i++] !== ")") throw fail(); return v; }
    if (!t || !/^\d/.test(t)) throw fail();
    return D(t);
  };
  const term = () => {
    let v = factor();
    while (tokens[i] === "*" || tokens[i] === "/") {
      const op = tokens[i++], f = factor();
      if (op === "/" && f.isZero()) throw new Error("Cannot divide by zero.");
      v = op === "*" ? v.times(f) : v.div(f);
    }
    return v;
  };
  const sum = (): Decimal => {
    let v = term();
    while (tokens[i] === "+" || tokens[i] === "-") v = tokens[i++] === "+" ? v.plus(term()) : v.minus(term());
    return v;
  };
  const v = sum();
  if (i !== tokens.length) throw fail();
  return v;
}
