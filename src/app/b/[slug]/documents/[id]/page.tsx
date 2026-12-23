import type { Metadata } from "next";
import { Download } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { PageHeader } from "@/components/bits";
import { CopyButton } from "@/components/copy-button";
import { DOC_TYPES } from "@/components/doc-types";
import { ActionButton, FormDialog } from "@/components/form-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { fmtDate } from "@/lib/format";
import { can } from "@/lib/permissions";
import { requirePermission } from "@/server/context";
import { notFound } from "@/server/errors";
import { orNotFound } from "@/server/page";
import { pageCtx } from "@/server/session";

export const metadata: Metadata = { title: "Document" };
export default async function Page({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const { d, del } = await orNotFound(pageCtx(slug, async (c) => { requirePermission(c, "documents.manage"); const d = await c.db.document.findUnique({ where: { id } }); if (!d) throw notFound("Document"); return { d, del: can(c.role, "records.delete") }; }));
  return (
    <>
      <PageHeader title={d.title} description={`Changed ${fmtDate(d.updatedAt)}`}><CopyButton text={d.content} /><Button asChild variant="outline"><a href={`/b/${slug}/pdf/document/${id}`}><Download />PDF</a></Button><FormDialog key={d.updatedAt.toISOString()} title="Edit document" trigger="Edit" action="document.save" hidden={{ id }} fields={[{ name: "title", label: "Title", required: true, defaultValue: d.title }, { name: "type", label: "Type", type: "select", required: true, options: DOC_TYPES, defaultValue: d.type }, { name: "content", label: "Text", type: "textarea", required: true, defaultValue: d.content }]} /></PageHeader>
      <Card className="max-w-3xl"><CardContent className="prose-chat py-6"><ReactMarkdown remarkPlugins={[remarkGfm]} disallowedElements={["img"]}>{d.content}</ReactMarkdown></CardContent></Card>
      {del && <div className="mt-4"><ActionButton action="document.delete" input={{ id }} trigger="Delete document" variant="ghost" confirm={`“${d.title}” will be deleted permanently.`} confirmLabel="Delete" /></div>}
    </>
  );
}
