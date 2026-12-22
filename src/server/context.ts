import "server-only";
import type { Business, Prisma, Subscription } from "@/generated/prisma/client";
import { todayIn } from "@/lib/dates";
import { can, FEATURE_LABEL, hasFeature, type Feature, type Permission, type PlanName, type RoleName } from "@/lib/permissions";
import { tenantTx, type Tx } from "./db";
import { AppError, forbidden } from "./errors";
import { effectivePlan } from "./billing/plan";

export type Source = "WEB" | "AI" | "SYSTEM" | "ADMIN";

/** Who is acting. Produced only by `authenticate` (session.ts), jobs, or tests. */
export interface Actor {
  businessId: string;
  userId: string | null;
  name: string;
  role: RoleName;
  source: Source;
}

/** Everything a service needs. `db` can only see `business`. */
export interface Ctx extends Actor {
  db: Tx;
  business: Business;
  subscription: Subscription | null;
  plan: PlanName;
  today: Date;
}

export function withTenant<T>(actor: Actor, fn: (ctx: Ctx) => Promise<T>, timeout?: number): Promise<T> {
  return tenantTx(actor.businessId, async (db) => {
    const business = await db.business.findUniqueOrThrow({ where: { id: actor.businessId } });
    const subscription = await db.subscription.findUnique({ where: { businessId: actor.businessId } });
    return fn({ ...actor, db, business, subscription, plan: effectivePlan(subscription), today: todayIn(business.timezone) });
  }, timeout);
}

export function requirePermission(ctx: Ctx, ...ps: Permission[]) {
  for (const p of ps) if (!can(ctx.role, p)) throw forbidden();
}

export function requireFeature(ctx: Ctx, f: Feature) {
  if (!hasFeature(ctx.plan, f)) throw new AppError(`${FEATURE_LABEL[f]} is not included in your current plan. Upgrade to use it.`, 402, "plan_limit");
}

export async function audit(ctx: Ctx, action: string, entity: string, entityId: string | null, details?: Prisma.InputJsonValue) {
  await ctx.db.auditLog.create({
    data: { businessId: ctx.businessId, userId: ctx.userId, actorName: ctx.name, source: ctx.source, action, entity, entityId, details },
  });
}

/** INV-00001 style numbers, gap-free per business because the counter row is locked by the transaction. */
export async function nextNumber(ctx: Ctx, kind: "INV" | "QUO" | "SAL" | "REC" | "PO" | "BIL") {
  const row = await ctx.db.numberSequence.upsert({
    where: { businessId_kind: { businessId: ctx.businessId, kind } },
    create: { businessId: ctx.businessId, kind, value: 1 },
    update: { value: { increment: 1 } },
  });
  return `${kind}-${String(row.value).padStart(5, "0")}`;
}

/** Locks a row so concurrent payments or stock changes are applied one at a time. */
export async function lockRow(ctx: Ctx, table: "Invoice" | "Bill" | "Product" | "Loan" | "FinancialAccount" | "PurchaseOrder" | "PayrollRun" | "PendingAction" | "Business", id: string) {
  await ctx.db.$queryRawUnsafe(`SELECT id FROM "${table}" WHERE id = $1 FOR UPDATE`, id);
}
