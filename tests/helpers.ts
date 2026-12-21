import { randomUUID } from "node:crypto";
import type { Plan, Role } from "@/generated/prisma/client";
import { addDays, parseDate } from "@/lib/dates";
import { withTenant, type Actor, type Ctx } from "@/server/context";
import { systemDb } from "@/server/db";
import { createBusiness } from "@/server/services/workspace";

export async function makeUser(name = "Ama Test") {
  const id = randomUUID();
  return systemDb.user.create({ data: { id, name, email: `${id}@test.local`, emailVerified: true } });
}
/** Every test gets its own business, so files can run in parallel on one database. */
export async function makeBusiness(plan: Plan = "BUSINESS", currency = "GHS") {
  const user = await makeUser();
  const business = await createBusiness(user, { name: "Test Shop", country: "GH", currency });
  await systemDb.subscription.update({ where: { businessId: business.id }, data: { plan, status: "ACTIVE", trialEndsAt: null, provider: "manual", currentPeriodEnd: plan === "FREE" ? null : addDays(new Date(), 20) } });
  const actor: Actor = { businessId: business.id, userId: user.id, name: user.name, role: "OWNER", source: "WEB" };
  const as = <T>(fn: (c: Ctx) => Promise<T>, role: Role = "OWNER") => withTenant({ ...actor, role }, fn);
  const cash = await as((c) => c.db.financialAccount.findFirstOrThrow());
  const cat = (name: string) => as((c) => c.db.category.findFirstOrThrow({ where: { name } }));
  return { user, business, actor, as, cash, cat };
}
export const day = (n = 0) => addDays(parseDate(new Date().toISOString().slice(0, 10)), n);
export const iso = (n = 0) => day(n).toISOString().slice(0, 10);
