import Image from "next/image";
import Link from "next/link";
import { Check } from "lucide-react";
import { Wordmark } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import { COUNTRIES } from "@/lib/countries";
import { money } from "@/lib/format";
import { PLAN_ORDER, PLANS, TRIAL_DAYS, TRIAL_PLAN } from "@/lib/permissions";
import { priceFor } from "@/server/billing/service";
import { getUser } from "@/server/session";
import dark from "../../public/dashboard-dark.png";
import light from "../../public/dashboard-light.png";

const AREAS = [
  ["Money", "Cash, bank and mobile money in one place, with budgets, bills, loans and as many currencies as you trade in."],
  ["Sales", "Invoices, quotations and receipts as PDFs you can send on WhatsApp or email. See who owes you and for how long."],
  ["Stock", "Know what is running low, what sells fast and how much money is sitting on the shelf."],
  ["People", "Customers, suppliers and staff, with attendance, leave, salaries and tasks."],
] as const;
const RULES = [
  ["Answers come from your records", "The assistant looks figures up and calculates them exactly. It marks any amount it couldn't trace back to your books."],
  ["Money moves only when you say so", "It can write drafts, tasks and letters for you. Recording payments, changing stock, sending emails and removing records wait until you press Confirm."],
  ["Your business stays private", "Each business is separated inside the database itself. Staff see only what their role allows."],
] as const;

export default async function Page({ searchParams }: { searchParams: Promise<{ country?: string }> }) {
  const [user, sp] = await Promise.all([getUser(), searchParams]);
  const country = COUNTRIES.find((c) => c.code === sp.country)?.code;
  const prices = await Promise.all(PLAN_ORDER.map((p) => priceFor(p, country ?? "*")));
  return (
    <>
      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6"><Wordmark /><nav className="flex items-center gap-2">{user ? <Button asChild><Link href="/businesses">Open your business</Link></Button> : <><Button asChild variant="ghost"><Link href="/login">Sign in</Link></Button><Button asChild className="max-sm:hidden"><Link href="/signup">Start free</Link></Button></>}</nav></header>
      <main>
        <section className="mx-auto max-w-6xl px-4 pt-10 sm:px-6 sm:pt-16">
          <h1 className="max-w-3xl text-4xl leading-[1.1] font-semibold tracking-tight sm:text-5xl">Know where your business stands, every day.</h1>
          <p className="mt-5 max-w-xl text-lg text-muted-foreground">Record sales, expenses, stock and staff in one place. Then ask questions in plain words and get answers from your own books.</p>
          <div className="mt-7 flex flex-wrap items-center gap-4"><Button asChild size="lg"><Link href={user ? "/businesses" : "/signup"}>{user ? "Open your business" : "Start free"}</Link></Button><p className="text-sm text-muted-foreground">{TRIAL_DAYS} days of {PLANS[TRIAL_PLAN].name} included. No card needed.</p></div>
          <figure className="mt-12"><div className="overflow-hidden rounded-xl border shadow-lg"><Image src={light} alt="The dashboard: revenue, expenses, profit, cash balance, debts, and a chart of revenue and costs" priority sizes="(max-width: 1152px) 100vw, 1104px" className="dark:hidden" /><Image src={dark} alt="" sizes="(max-width: 1152px) 100vw, 1104px" className="hidden dark:block" /></div><figcaption className="mt-3 text-center text-xs text-muted-foreground">The demo workspace, filled with sample data</figcaption></figure>
        </section>
        <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6"><h2 className="text-2xl font-semibold sm:text-3xl">One place for the whole business</h2><dl className="mt-8 grid gap-x-12 gap-y-8 sm:grid-cols-2">{AREAS.map(([t, d]) => <div key={t} className="border-t pt-5"><dt className="text-lg font-semibold">{t}</dt><dd className="mt-1.5 text-muted-foreground">{d}</dd></div>)}</dl></section>
        <section className="border-y bg-card"><div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[1fr_1.4fr]"><h2 className="text-2xl font-semibold sm:text-3xl">An assistant you can check</h2><dl className="space-y-6">{RULES.map(([t, d]) => <div key={t}><dt className="font-semibold">{t}</dt><dd className="mt-1 text-muted-foreground">{d}</dd></div>)}</dl></div></section>
        <section id="pricing" className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-4"><h2 className="text-2xl font-semibold sm:text-3xl">Prices</h2><form action="/#pricing" className="flex gap-2"><Select key={country ?? "*"} name="country" defaultValue={country ?? ""} aria-label="Country" className="w-auto max-w-52"><option value="">All countries</option>{COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</Select><Button variant="outline">Show prices</Button></form></div>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{PLAN_ORDER.map((p, i) => <Card key={p} className="flex flex-col p-6"><h3 className="font-semibold">{PLANS[p].name}</h3><p className="mt-1 text-sm text-muted-foreground">{PLANS[p].tagline}</p><p className="mt-4 text-3xl font-semibold tabular-nums">{prices[i]!.amount ? money(prices[i]!.amount, prices[i]!.currency).replace(/\.00$/, "") : "Free"}</p><p className="text-sm text-muted-foreground">{prices[i]!.amount ? "a month" : "for as long as you like"}</p><ul className="mt-5 space-y-2.5 text-sm">{PLANS[p].bullets.map((b) => <li key={b} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-primary" />{b}</li>)}</ul></Card>)}</div>
        </section>
      </main>
      <footer className="border-t"><div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-8 text-sm text-muted-foreground sm:px-6"><Wordmark /><p>Not a licensed accounting or tax service. Check important decisions with a professional.</p></div></footer>
    </>
  );
}
