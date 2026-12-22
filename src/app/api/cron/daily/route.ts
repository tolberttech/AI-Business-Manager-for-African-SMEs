import { createHash, timingSafeEqual } from "node:crypto";
import { runDaily } from "@/server/services/jobs";
export const maxDuration = 300;
const h = (s: string) => createHash("sha256").update(s).digest();
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || !timingSafeEqual(h(req.headers.get("authorization") ?? ""), h(`Bearer ${secret}`))) return new Response("Unauthorized", { status: 401 });
  return Response.json(await runDaily());
}
