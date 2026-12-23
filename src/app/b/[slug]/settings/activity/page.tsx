import type { Metadata } from "next";
import { Empty, PageHeader, Pager } from "@/components/bits";
import { SettingsTabs } from "@/components/section-tabs";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { fmtDateTime, titleCase } from "@/lib/format";
import { requirePermission } from "@/server/context";
import { orNotFound } from "@/server/page";
import { pageCtx } from "@/server/session";

export const metadata: Metadata = { title: "Activity log" };
const SIZE = 50;
const words = (a: string) => titleCase(a.replace(/\./g, " "));
const detail = (d: unknown) => (d && typeof d === "object" ? Object.entries(d).filter(([, v]) => v !== null && typeof v !== "object").map(([k, v]) => `${k.replace(/([A-Z])/g, " $1").toLowerCase()}: ${v}`).join(", ") : "");
export default async function Page({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ page?: string }> }) {
  const { slug } = await params, page = Math.max(1, Math.trunc(Number((await searchParams).page)) || 1);
  const d = await orNotFound(pageCtx(slug, async (c) => { requirePermission(c, "audit.view"); return { rows: await c.db.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: SIZE, skip: (page - 1) * SIZE }), n: await c.db.auditLog.count(), tz: c.business.timezone }; }));
  return (
    <>
      <PageHeader title="Settings" /><SettingsTabs slug={slug} active="activity" />
      <Card>{!d.rows.length ? <Empty title="No activity yet" /> : <Table><THead><TR><TH>When</TH><TH>Who</TH><TH>What</TH></TR></THead><TBody>{d.rows.map((r) => <TR key={r.id}><TD className="whitespace-nowrap">{fmtDateTime(r.createdAt, d.tz)}</TD><TD>{r.actorName}{r.source === "AI" && <Badge className="ml-2">With the assistant</Badge>}{r.source === "ADMIN" && <Badge variant="warning" className="ml-2">Platform admin</Badge>}</TD><TD><span className="font-medium">{words(r.action)}</span><span className="block text-xs break-words text-muted-foreground">{detail(r.details)}</span></TD></TR>)}</TBody></Table>}<Pager page={page} pages={Math.ceil(d.n / SIZE)} params={{}} /></Card>
      <p className="mt-3 text-xs text-muted-foreground">Entries can&apos;t be edited or deleted by anyone in your business.</p>
    </>
  );
}
