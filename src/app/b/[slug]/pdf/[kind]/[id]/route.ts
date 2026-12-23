import { requirePermission, withTenant, type Ctx } from "@/server/context";
import { notFound } from "@/server/errors";
import { fileResponse, handle } from "@/server/http";
import { documentPdf, invoicePdf, receiptPdf } from "@/server/services/pdf";
import { getInvoice } from "@/server/services/sales";
import { authenticate } from "@/server/session";

const makers: Record<string, (ctx: Ctx, id: string) => Promise<{ name: string; body: Buffer }>> = {
  async invoice(ctx, id) { const i = await getInvoice(ctx, id); return { name: i.number, body: await invoicePdf(ctx, i) }; },
  async receipt(ctx, id) {
    requirePermission(ctx, "sales.view");
    const p = await ctx.db.payment.findUnique({ where: { id } });
    if (!p) throw notFound("Receipt");
    return { name: p.receiptNumber, body: await receiptPdf(ctx, await getInvoice(ctx, p.invoiceId), id) };
  },
  async document(ctx, id) {
    requirePermission(ctx, "documents.manage");
    const d = await ctx.db.document.findUnique({ where: { id } });
    if (!d) throw notFound("Document");
    return { name: d.title, body: await documentPdf(ctx, d) };
  },
};
export const GET = (_: Request, { params }: { params: Promise<{ slug: string; kind: string; id: string }> }) => handle(async () => {
  const { slug, kind, id } = await params;
  const actor = await authenticate(slug);
  if (!Object.hasOwn(makers, kind)) throw notFound("File");
  const f = await withTenant(actor, (ctx) => makers[kind]!(ctx, id));
  return fileResponse(f.body, `${f.name}.pdf`, "application/pdf");
});
