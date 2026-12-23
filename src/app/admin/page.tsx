import { PageHeader, Stat } from "@/components/bits";
import { adminOverview } from "@/server/services/admin";
import { requireAdmin } from "@/server/session";
export default async function Page() {
  await requireAdmin();
  const o = await adminOverview();
  return <><PageHeader title="Overview" description="Demo workspaces are not counted." /><div className="grid grid-cols-2 gap-3 lg:grid-cols-4"><Stat label="Monthly revenue" value={o.mrr.join(" + ") || "None yet"} hint="from running paid plans" /><Stat label="Paying businesses" value={String(o.paying)} hint={`${o.byPlan.STARTER} Starter, ${o.byPlan.PROFESSIONAL} Professional, ${o.byPlan.BUSINESS} Business`} href="/admin/businesses" /><Stat label="On trial" value={String(o.trials)} /><Stat label="Businesses" value={String(o.businesses)} hint={`${o.newWeek} new this week`} href="/admin/businesses" /><Stat label="People" value={String(o.users)} /><Stat label="Errors in 24 hours" value={String(o.errors)} tone={o.errors ? "danger" : undefined} href="/admin/health" /><Stat label="Payment events not processed" value={String(o.failedHooks)} tone={o.failedHooks ? "danger" : undefined} href="/admin/health" /></div></>;
}
