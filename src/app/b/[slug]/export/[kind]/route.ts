import { isoDate } from "@/lib/format";
import { audit, requireFeature, requirePermission, withTenant } from "@/server/context";
import { notFound } from "@/server/errors";
import { fileResponse, handle } from "@/server/http";
import { rateLimit } from "@/server/rate-limit";
import { buildReport, isReport, reportToPdf, reportToXlsx, resolveRange } from "@/server/services/exports";
import { authenticate } from "@/server/session";

export const maxDuration = 60;
export const GET = (req: Request, { params }: { params: Promise<{ slug: string; kind: string }> }) => handle(async () => {
  const { slug, kind } = await params;
  const actor = await authenticate(slug);
  await rateLimit(`export:${actor.userId}`, 30, 300);
  const q = Object.fromEntries(new URL(req.url).searchParams);
  const xlsx = q.format === "xlsx";
  const { file, name } = await withTenant(actor, async (ctx) => {
    requireFeature(ctx, "export");
    requirePermission(ctx, "finance.view");
    if (!isReport(kind)) throw notFound("Report");
    const range = resolveRange(ctx.today, q);
    const report = await buildReport(ctx, kind, range);
    await audit(ctx, "report.export", "Report", null, { report: kind, format: xlsx ? "xlsx" : "pdf" });
    return { file: await (xlsx ? reportToXlsx : reportToPdf)(ctx, report), name: `${ctx.business.name} ${report.title} ${isoDate(range.to)}` };
  }, 55_000);
  return fileResponse(file, `${name}.${xlsx ? "xlsx" : "pdf"}`, xlsx ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "application/pdf");
});
