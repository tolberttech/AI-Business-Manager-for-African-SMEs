import { redirect } from "next/navigation";
import { listMyBusinesses, requireUser } from "@/server/session";
/** Entry point after sign-in. */
export default async function Page() {
  const mine = await listMyBusinesses((await requireUser()).id);
  const b = mine.find((m) => !m.business.isDemo) ?? mine[0];
  redirect(b ? `/b/${b.business.slug}` : "/onboarding");
}
