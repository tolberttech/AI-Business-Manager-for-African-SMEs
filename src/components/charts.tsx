"use client";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { fmtMonth, money } from "@/lib/format";

export interface TrendPoint { month: string; revenue: number; expenses: number; profit: number }
const compact = (n: number) => new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);
const label = (m: string) => fmtMonth(`${m}-01`);

function Tip({ active, payload, currency }: { active?: boolean; payload?: readonly { payload?: TrendPoint }[]; currency: string }) {
  const p = payload?.[0]?.payload;
  if (!active || !p) return null;
  return (
    <div className="rounded-lg border bg-popover px-3 py-2 text-xs shadow-lg">
      <p className="mb-1 font-medium">{label(p.month)}</p>
      {([["Revenue", p.revenue, "var(--chart-1)"], ["Total costs", p.expenses, "var(--chart-2)"], ["Net profit", p.profit, ""]] as const).map(([k, v, c]) => (
        <p key={k} className="flex items-center gap-2 tabular-nums"><span className="size-2 rounded-sm" style={{ background: c || "transparent" }} /><span className="text-muted-foreground">{k}</span><span className="ml-auto pl-4 font-medium">{money(v, currency)}</span></p>
      ))}
    </div>
  );
}

export function TrendChart({ data, currency }: { data: TrendPoint[]; currency: string }) {
  return (
    <figure>
      <figcaption className="mb-3 flex gap-4 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-[var(--chart-1)]" />Revenue</span>
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-[var(--chart-2)]" />Total costs</span>
      </figcaption>
      <div className="h-60" aria-hidden>
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <BarChart data={data} margin={{ left: 0, right: 0, top: 4, bottom: 0 }} barGap={2} barCategoryGap="28%">
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="month" tickFormatter={(m: string) => label(m).split(" ")[0]!} tickLine={false} axisLine={{ stroke: "var(--border)" }} tick={{ fill: "var(--muted-foreground)", fontSize: 12 }} />
            <YAxis width={44} tickFormatter={compact} tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 12 }} />
            <Tooltip cursor={{ fill: "var(--muted)" }} content={(p) => <Tip active={p.active} payload={p.payload as readonly { payload?: TrendPoint }[]} currency={currency} />} />
            <Bar dataKey="revenue" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
            <Bar dataKey="expenses" fill="var(--chart-2)" radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-muted-foreground">Show as table</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-xs tabular-nums">
            <thead><tr className="text-left text-muted-foreground"><th className="py-1.5 font-medium">Month</th><th className="text-right font-medium">Revenue</th><th className="text-right font-medium">Costs</th><th className="text-right font-medium">Profit</th></tr></thead>
            <tbody>{data.map((d) => <tr key={d.month} className="border-t"><td className="py-1.5 whitespace-nowrap">{label(d.month)}</td>{[d.revenue, d.expenses, d.profit].map((v, i) => <td key={i} className="pl-3 text-right">{money(v, currency)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

/** Horizontal bars for ranked amounts, with the value written on each row. */
export function RankBars({ rows, currency }: { rows: { name: string; value: number }[]; currency: string }) {
  const max = Math.max(...rows.map((r) => Math.abs(r.value)), 1);
  return (
    <ul className="space-y-3 text-sm">
      {rows.map((r) => (
        <li key={r.name}>
          <div className="mb-1 flex justify-between gap-3"><span className="truncate">{r.name}</span><span className="whitespace-nowrap tabular-nums">{money(r.value, currency)}</span></div>
          <div className="h-2 rounded-r bg-muted"><div className="h-2 rounded-r bg-[var(--chart-1)]" style={{ width: `${Math.max(1, (Math.abs(r.value) / max) * 100)}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}
