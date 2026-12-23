import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { Empty, PageHeader } from "@/components/bits";
import { DOC_TYPES } from "@/components/doc-types";
import { FormDialog } from "@/components/form-dialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { fmtDate } from "@/lib/format";
import { requirePermission } from "@/server/context";
import { orNotFound } from "@/server/page";
import { pageCtx } from "@/server/session";

export const metadata: Metadata = { title: "Documents" };
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const rows = await orNotFound(pageCtx(slug, async (c) => { requirePermission(c, "documents.manage"); return c.db.document.findMany({ orderBy: { updatedAt: "desc" }, take: 200 }); }));
  return (
    <>
      <PageHeader title="Documents" description="Letters, messages and marketing plans."><Button asChild variant="outline"><Link href={`/b/${slug}/assistant`}>Write with the assistant</Link></Button><FormDialog title="New document" trigger={<><Plus />New document</>} action="document.save" fields={[{ name: "title", label: "Title", required: true }, { name: "type", label: "Type", type: "select", required: true, options: DOC_TYPES }, { name: "content", label: "Text", type: "textarea", required: true }]} /></PageHeader>
      <Card>{!rows.length ? <Empty title="No documents yet">Ask the assistant to write a letter, a customer message or a marketing plan, and tell it to save the result.</Empty> : <Table><THead><TR><TH>Title</TH><TH>Type</TH><TH num>Changed</TH></TR></THead><TBody>{rows.map((r) => <TR key={r.id}><TD><Link className="font-medium hover:underline" href={`/b/${slug}/documents/${r.id}`}>{r.title}</Link></TD><TD>{DOC_TYPES.find((t) => t.value === r.type)?.label ?? "Other"}</TD><TD num>{fmtDate(r.updatedAt)}</TD></TR>)}</TBody></Table>}</Card>
    </>
  );
}
