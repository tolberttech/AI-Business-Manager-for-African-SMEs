/** Client-safe formatting helpers. */
const cache = new Map<string, Intl.NumberFormat>();

export function money(amount: number | string | { toString(): string }, currency: string, compact = false) {
  const key = currency + compact;
  let f = cache.get(key);
  if (!f) {
    f = new Intl.NumberFormat("en", {
      style: "currency",
      currency,
      currencyDisplay: "code",
      ...(compact ? { notation: "compact", maximumFractionDigits: 1 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    });
    cache.set(key, f);
  }
  return f.format(Number(amount.toString())).replace(/\u00a0/g, " ");
}

export const qty = (n: { toString(): string }) =>
  new Intl.NumberFormat("en", { maximumFractionDigits: 3 }).format(Number(n.toString()));

/** Calendar dates are stored as UTC midnight, so they are always formatted in UTC. */
export const fmtDate = (d: Date | string | null | undefined) =>
  d ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(d)) : "—";

export const fmtDateTime = (d: Date | string, timeZone = "UTC") =>
  new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone }).format(new Date(d));

export const fmtMonth = (d: Date | string) =>
  new Intl.DateTimeFormat("en", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(d));

export const isoDate = (d: Date) => d.toISOString().slice(0, 10);
export const titleCase = (s: string) => s.toLowerCase().replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
