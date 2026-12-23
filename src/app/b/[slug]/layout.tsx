import type { Metadata } from "next";
import { Shell } from "@/components/shell/shell";
import { fmtDateTime } from "@/lib/format";
import { can, PLANS } from "@/lib/permissions";
import { listNotifications } from "@/server/services/workspace";
import { systemDb } from "@/server/db";
import { listMyBusinesses, pageCtx, requireUser } from "@/server/session";

export const metadata: Metadata = { robots: { index: false } };

export default async function Layout({ params, children }: { params: Promise<{ slug: string }>; children: React.ReactNode }) {
  const { slug } = await params;
  const user = await requireUser();
  const d = await pageCtx(slug, async (c) => ({
    business: { slug, name: c.business.name, currency: c.business.currency, role: c.role, isDemo: c.business.isDemo, logo: c.business.logoFileId ? `/b/${slug}/files/${c.business.logoFileId}` : null, planLabel: c.business.isDemo ? "Demo" : c.subscription?.status === "TRIALING" && c.plan !== "FREE" ? `${PLANS[c.plan].name} trial` : `${PLANS[c.plan].name} plan` },
    notifications: (await listNotifications(c)).map((n) => ({ id: n.id, title: n.title, body: n.body, link: n.link, read: !!n.readAt, when: fmtDateTime(n.createdAt, c.business.timezone) })),
    banner: bannerFor(c.subscription, can(c.role, "billing.manage") && !c.business.isDemo),
  }));
  const [mine, me] = await Promise.all([listMyBusinesses(user.id), systemDb.user.findUnique({ where: { id: user.id }, select: { isPlatformAdmin: true } })]);
  return (
    <Shell workspace={d.business} businesses={mine.map((m) => ({ slug: m.business.slug, name: m.business.name }))} user={{ name: user.name, email: user.email, admin: !!me?.isPlatformAdmin }} notifications={d.notifications} banner={d.banner ? { text: d.banner, href: `/b/${slug}/settings/billing` } : null}>
      {children}
    </Shell>
  );
}

function bannerFor(s: { status: string; plan: keyof typeof PLANS; trialEndsAt: Date | null; currentPeriodEnd: Date | null } | null, show: boolean) {
  if (!s || !show || s.plan === "FREE") return null;
  const left = (d: Date) => Math.ceil((d.getTime() - Date.now()) / 86_400_000);
  if (s.status === "TRIALING" && s.trialEndsAt) {
    const n = left(s.trialEndsAt);
    return n <= 0 ? "Your trial has ended. Your records are safe on the Free plan." : n <= 7 ? `Your trial ends in ${n} ${n === 1 ? "day" : "days"}.` : null;
  }
  if (s.status === "PAST_DUE") return "Your last subscription payment failed.";
  if (s.currentPeriodEnd && left(s.currentPeriodEnd) <= 0) return "Your plan has ended. Renew to keep its features.";
  return null;
}
