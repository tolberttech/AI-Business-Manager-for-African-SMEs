"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { money } from "@/lib/format";
import { PLAN_ORDER, PLANS, type PlanName } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { changeAtPeriodEnd, checkout } from "@/server/actions";
import { useWorkspace } from "./workspace";

export interface PlanPrice { plan: PlanName; amount: number; currency: string; providers: { id: string; label: string }[] }
interface Props { prices: PlanPrice[]; current: PlanName; paid: boolean; autoRenews: boolean; pending: PlanName | null; endsOn: string | null; disabled: boolean; support: string | null }

export function PlanPicker({ prices, current, paid, autoRenews, pending, endsOn, disabled, support }: Props) {
  const { slug } = useWorkspace(), router = useRouter();
  const [busy, start] = useTransition();
  const [buy, setBuy] = useState<PlanPrice | null>(null);
  const [down, setDown] = useState<PlanName | null>(null);
  const rank = (p: PlanName) => PLAN_ORDER.indexOf(p);
  const lost = { ok: false as const, error: "We couldn't reach the server. Please try again." };
  const pay = (plan: PlanName, provider: string) => start(async () => {
    const r = await checkout(slug, plan, provider).catch(() => lost);
    if (!r.ok) return void toast.error(r.error);
    if (r.url) window.location.assign(r.url);
    else { toast.success("Your plan is upgraded"); setBuy(null); router.refresh(); }
  });
  const change = (plan: PlanName) => start(async () => {
    const r = await changeAtPeriodEnd(slug, plan).catch(() => lost);
    if (!r.ok) return void toast.error(r.error);
    toast.success(r.message); setDown(null); router.refresh();
  });
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{prices.map((p) => {
        const def = PLANS[p.plan], isCur = p.plan === current, lower = paid && rank(p.plan) < rank(current);
        return (
          <Card key={p.plan} className={cn("flex flex-col p-5", isCur && "border-primary ring-1 ring-primary")}>
            <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">{def.name}</h3>{isCur && <Badge variant="success">{paid || p.plan === "FREE" ? "Current plan" : "On trial"}</Badge>}{pending === p.plan && <Badge variant="warning">From {endsOn}</Badge>}</div>
            <p className="mt-2 text-2xl font-semibold tabular-nums">{p.amount ? money(p.amount, p.currency).replace(/\.00$/, "") : "Free"}{!!p.amount && <span className="text-sm font-normal text-muted-foreground"> a month</span>}</p>
            <ul className="my-4 flex-1 space-y-2 text-sm">{def.bullets.map((b) => <li key={b} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-primary" />{b}</li>)}</ul>
            {disabled ? null : pending === p.plan ? <Button variant="outline" disabled={busy} onClick={() => change(current)}>Keep {PLANS[current].name} instead</Button>
              : lower ? <Button variant="outline" disabled={busy} onClick={() => setDown(p.plan)}>{p.plan === "FREE" ? "Cancel paid plan" : `Switch on ${endsOn}`}</Button>
              : p.plan === "FREE" ? null
              : isCur && paid && autoRenews ? <p className="text-center text-sm text-muted-foreground">{pending ? `Ends ${endsOn}` : `Renews ${endsOn}`}</p>
              : <Button variant={isCur || rank(p.plan) > rank(current) || !paid ? "default" : "outline"} disabled={busy} onClick={() => setBuy(p)}>{isCur && paid ? "Pay for another month" : paid ? "Upgrade" : `Choose ${def.name}`}</Button>}
          </Card>
        );
      })}</div>
      <Dialog open={!!buy} onOpenChange={(o) => !o && setBuy(null)}>{buy && (
        <DialogContent title={`${PLANS[buy.plan].name}: ${money(buy.amount, buy.currency)} a month`} description={paid && autoRenews ? "The upgrade starts now. Your saved card is charged for the rest of this period." : buy.providers.length ? "You'll pay on the provider's secure page. We never see or store your card details." : undefined}>
          {paid && autoRenews ? <Button className="w-full" disabled={busy} onClick={() => pay(buy.plan, "stripe")}>{busy && <Loader2 className="animate-spin" />}Upgrade and pay the difference</Button>
            : buy.providers.length ? <div className="space-y-2">{buy.providers.map((x) => <Button key={x.id} variant="outline" className="h-12 w-full justify-start" disabled={busy} onClick={() => pay(buy.plan, x.id)}>{busy && <Loader2 className="animate-spin" />}{x.label}</Button>)}</div>
            : <p className="text-sm">Online payment in {buy.currency} isn&apos;t available yet. {support ? <>Write to <a className="text-primary underline" href={`mailto:${support}`}>{support}</a> to pay another way.</> : "Contact the platform administrator to pay another way."}</p>}
          {paid && !autoRenews && rank(buy.plan) > rank(current) && <p className="mt-3 text-xs text-muted-foreground">The upgrade starts right away. The unused part of your {PLANS[current].name} plan is added as extra days.</p>}
        </DialogContent>)}</Dialog>
      <Dialog open={!!down} onOpenChange={(o) => !o && setDown(null)}>{down && (
        <DialogContent title={down === "FREE" ? "Cancel your paid plan?" : `Switch to ${PLANS[down].name}?`} description={`You keep ${PLANS[current].name} until ${endsOn}. After that, features outside the ${PLANS[down].name} plan are locked, but none of your records are deleted.`}>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><Button variant="outline" onClick={() => setDown(null)}>Keep {PLANS[current].name}</Button><Button disabled={busy} onClick={() => change(down)}>{busy && <Loader2 className="animate-spin" />}{down === "FREE" ? "Cancel plan" : "Switch plan"}</Button></div>
        </DialogContent>)}</Dialog>
    </>
  );
}
