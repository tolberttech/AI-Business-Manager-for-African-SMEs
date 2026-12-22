import { redirect } from "next/navigation";
import { confirmCharge } from "@/server/billing/service";
import { systemDb } from "@/server/db";
import { reportError } from "@/server/log";
import { requireUser } from "@/server/session";

/** Where payment providers send the browser back. The outcome is always checked with the provider. */
export async function GET(req: Request) {
  const user = await requireUser();
  const ref = new URL(req.url).searchParams.get("ref") ?? "";
  const p = await systemDb.billingPayment.findFirst({ where: { reference: ref, business: { memberships: { some: { userId: user.id } } } }, include: { business: { select: { slug: true } } } });
  if (!p) redirect("/businesses");
  const result = await confirmCharge(ref).catch(async (e) => { await reportError(e, { source: "billing-return", ref }); return "pending" as const; });
  redirect(`/b/${p.business.slug}/settings/billing?payment=${result}`);
}
