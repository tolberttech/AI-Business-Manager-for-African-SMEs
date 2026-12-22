import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, Lock } from "lucide-react";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { FEATURE_LABEL, PLANS, PLAN_ORDER, hasFeature, type Feature } from "@/lib/permissions";
import { cn } from "@/lib/utils";

export function PageHeader({ title, description, children }: { title: React.ReactNode; description?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0"><h1 className="text-2xl font-semibold tracking-tight">{title}</h1>{description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}</div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

export function Stat({ label, value, hint, change, goodWhenUp = true, href, tone }: { label: string; value: string; hint?: React.ReactNode; change?: number | null; goodWhenUp?: boolean; href?: string; tone?: "danger" }) {
  const good = change != null && (change >= 0) === goodWhenUp;
  const body = (
    <Card className={cn("h-full p-4 sm:p-5", href && "transition-colors hover:border-input")}>
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className={cn("mt-1.5 text-lg font-semibold tracking-tight break-words tabular-nums sm:text-xl", tone === "danger" && "text-destructive")}>{value}</p>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
        {/* Changes against a tiny or negative base are arithmetic noise. */}
        {change != null && change !== 0 && Math.abs(change) < 1000 && <span className={cn("inline-flex items-center gap-0.5 font-medium", good ? "text-accent-foreground" : "text-destructive")}>{change > 0 ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />}{Math.abs(change)}%</span>}
        {hint}
      </div>
    </Card>
  );
  return href ? <Link href={href} className="block h-full rounded-xl">{body}</Link> : body;
}

export function Empty({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return <div className="px-6 py-12 text-center"><p className="font-medium">{title}</p>{children && <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{children}</p>}{action && <div className="mt-4 flex justify-center gap-2">{action}</div>}</div>;
}

/** Shown instead of a page the current plan doesn't include. */
export function UpgradeWall({ feature, slug, canBill }: { feature: Feature; slug: string; canBill: boolean }) {
  const plan = PLAN_ORDER.find((p) => hasFeature(p, feature))!;
  return (
    <Card className="mx-auto max-w-lg">
      <div className="p-8 text-center">
        <Lock className="mx-auto size-6 text-muted-foreground" />
        <h2 className="mt-3 text-lg font-semibold">{FEATURE_LABEL[feature]}</h2>
        <p className="mt-1 text-sm text-muted-foreground">Included from the {PLANS[plan].name} plan. {canBill ? "Records you already have are kept." : "Ask the business owner to upgrade."}</p>
        {canBill && <Button asChild className="mt-5"><Link href={`/b/${slug}/settings/billing`}>See plans</Link></Button>}
      </div>
    </Card>
  );
}

export function Tabs({ items, active }: { items: { href: string; label: string; key: string }[]; active: string }) {
  return (
    <nav aria-label="Sections" className="-mx-4 mb-5 flex gap-1 overflow-x-auto border-b px-4 sm:mx-0 sm:px-0">
      {items.map((t) => <Link key={t.key} href={t.href} aria-current={t.key === active ? "page" : undefined} className={cn("-mb-px border-b-2 border-transparent px-3 py-2.5 text-sm font-medium whitespace-nowrap text-muted-foreground hover:text-foreground", t.key === active && "border-primary text-foreground")}>{t.label}</Link>)}
    </nav>
  );
}

/** Filters live in the URL, so they work without JavaScript and can be shared. */
export function FilterBar({ q, placeholder, selects = [], keep = {} }: { q?: string; placeholder?: string; selects?: { name: string; label: string; value?: string; options: { value: string; label: string }[] }[]; keep?: Record<string, string | undefined> }) {
  return (
    <form className="mb-4 flex flex-wrap gap-2">
      {Object.entries(keep).map(([k, v]) => v && <input key={k} type="hidden" name={k} value={v} />)}
      {placeholder && <Input type="search" name="q" defaultValue={q} placeholder={placeholder} aria-label={placeholder} className="min-w-44 flex-1 sm:max-w-72" />}
      {selects.map((s) => <Select key={s.name} name={s.name} defaultValue={s.value ?? ""} aria-label={s.label} className="w-auto"><option value="">{s.label}</option>{s.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Select>)}
      <Button type="submit" variant="outline">Filter</Button>
    </form>
  );
}

export function Pager({ page, pages, params }: { page: number; pages: number; params: Record<string, string | undefined> }) {
  if (pages <= 1) return null;
  const href = (p: number) => `?${new URLSearchParams(Object.entries({ ...params, page: String(p) }).filter((e): e is [string, string] => !!e[1]))}`;
  return (
    <div className="flex items-center justify-between border-t px-4 py-3 text-sm text-muted-foreground">
      <span>Page {page} of {pages}</span>
      <div className="flex gap-2">
        {page > 1 && <Button asChild variant="outline" size="sm"><Link href={href(page - 1)}>Previous</Link></Button>}
        {page < pages && <Button asChild variant="outline" size="sm"><Link href={href(page + 1)}>Next</Link></Button>}
      </div>
    </div>
  );
}

const DOC: Record<string, [string, BadgeVariant]> = { DRAFT: ["Draft", "outline"], SENT: ["Unpaid", "neutral"], PARTIAL: ["Part paid", "warning"], PAID: ["Paid", "success"], ACCEPTED: ["Accepted", "success"], VOID: ["Void", "outline"], OVERDUE: ["Overdue", "danger"] };
export function DocStatus({ status, type, overdue }: { status: string; type: string; overdue?: boolean }) {
  const [label, variant] = overdue ? DOC.OVERDUE! : type === "QUOTATION" && status === "SENT" ? (["Open", "neutral"] as const) : DOC[status]!;
  return <Badge variant={variant}>{label}</Badge>;
}
export const Definition = ({ items }: { items: [string, React.ReactNode][] }) => (
  <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2.5 text-sm">{items.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted-foreground">{k}</dt><dd className="min-w-0 text-right break-words sm:text-left">{v || "—"}</dd></div>)}</dl>
);
