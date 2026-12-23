import { withTenant } from "@/server/context";
import { fileResponse, handle } from "@/server/http";
import { authenticate } from "@/server/session";
import { readFileObject } from "@/server/storage";

export const GET = (_: Request, { params }: { params: Promise<{ slug: string; id: string }> }) => handle(async () => {
  const { slug, id } = await params;
  const { row, body } = await withTenant(await authenticate(slug), (ctx) => readFileObject(ctx, id));
  return fileResponse(body, row.name, row.mimeType, true);
});
