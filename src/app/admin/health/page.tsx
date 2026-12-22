import { Empty, PageHeader } from "@/components/bits";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { fmtDateTime } from "@/lib/format";
import { aiConfigured } from "@/server/ai";
import { stripeConfigured, CHARGE_PROVIDERS } from "@/server/billing/providers";
import { emailConfigured, googleConfigured } from "@/server/env";
import { adminHealth } from "@/server/services/admin";
import { requireAdmin } from "@/server/session";
export default async function Page() {
  await requireAdmin();
  const h = await adminHealth();
  const parts: [string, boolean][] = [["AI assistant", aiConfigured()], ["Email", emailConfigured()], ["File storage", !!process.env.S3_BUCKET], ["Google sign-in", googleConfigured()], ["Paystack", CHARGE_PROVIDERS.paystack.configured()], ["Flutterwave", CHARGE_PROVIDERS.flutterwave.configured()], ["Stripe", stripeConfigured()], ["Daily jobs", !!process.env.CRON_SECRET]];
  return (
    <>
      <PageHeader title="Health" />
      <Card className="mb-4"><CardHeader><CardTitle>Set up on this server</CardTitle></CardHeader><ul className="flex flex-wrap gap-2 p-5">{parts.map(([n, ok]) => <li key={n}><Badge variant={ok ? "success" : "outline"}>{n}: {ok ? "ready" : "not set up"}</Badge></li>)}</ul></Card>
      <Card className="mb-4"><CardHeader><CardTitle>Recent errors</CardTitle></CardHeader>{!h.errors.length ? <Empty title="No errors in the last 30 days" /> : <Table><THead><TR><TH>When</TH><TH>Error</TH></TR></THead><TBody>{h.errors.map((e) => <TR key={e.id}><TD className="align-top whitespace-nowrap">{fmtDateTime(e.createdAt)}</TD><TD><details><summary className="cursor-pointer break-words">{e.message.slice(0, 300)}</summary><pre className="mt-2 max-w-full overflow-x-auto text-xs text-muted-foreground">{e.stack}</pre></details></TD></TR>)}</TBody></Table>}</Card>
      <Card><CardHeader><CardTitle>Payment provider events</CardTitle></CardHeader>{!h.hooks.length ? <Empty title="No events received yet" /> : <Table><THead><TR><TH>When</TH><TH>Provider</TH><TH>Event</TH><TH>Result</TH></TR></THead><TBody>{h.hooks.map((w) => <TR key={w.id}><TD className="whitespace-nowrap">{fmtDateTime(w.createdAt)}</TD><TD>{w.provider}</TD><TD>{w.type}</TD><TD>{w.processedAt ? <Badge variant="success">Processed</Badge> : <span className="text-destructive">{w.error ?? "Waiting"}</span>}</TD></TR>)}</TBody></Table>}</Card>
    </>
  );
}
