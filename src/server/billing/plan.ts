import type { Subscription } from "@/generated/prisma/client";
import type { PlanName } from "@/lib/permissions";
import { D, type Num } from "@/lib/money";

/** Mobile money and bank renewals are manual, so paid plans get a short grace period. */
export const GRACE_DAYS = 3;
const DAY = 86_400_000;

export function effectivePlan(s: Subscription | null, now = new Date()): PlanName {
  if (!s || s.plan === "FREE") return "FREE";
  if (s.status === "TRIALING") return s.trialEndsAt && s.trialEndsAt > now ? s.plan : "FREE";
  if (s.status === "CANCELED") return s.currentPeriodEnd && s.currentPeriodEnd > now ? s.plan : "FREE";
  if (!s.currentPeriodEnd) return "FREE";
  return s.currentPeriodEnd.getTime() + GRACE_DAYS * DAY > now.getTime() ? s.plan : "FREE";
}

/**
 * Upgrading mid-period on a pay-per-period provider: the unused value of the old plan
 * is converted into extra days of the new one.
 */
export function upgradeCreditDays(periodEnd: Date | null, oldMonthly: Num, newMonthly: Num, now = new Date()) {
  if (!periodEnd || periodEnd <= now || D(newMonthly).lte(0)) return 0;
  const daysLeft = (periodEnd.getTime() - now.getTime()) / DAY;
  return D(daysLeft).times(D(oldMonthly)).div(D(newMonthly)).floor().toNumber();
}
