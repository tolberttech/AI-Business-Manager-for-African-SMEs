import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type Prisma } from "@/generated/prisma/client";

const g = globalThis as unknown as { __prisma?: PrismaClient };

/**
 * SYSTEM connection: not restricted to one business. Only authentication, membership
 * lookup, billing webhooks, scheduled jobs and the platform admin may use it.
 * Business features must go through `tenantTx`.
 */
export const systemDb =
  g.__prisma ??
  new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL, max: Number(process.env.DATABASE_POOL_MAX || 10) }),
  });
if (process.env.NODE_ENV !== "production") g.__prisma = systemDb;

export type Tx = Prisma.TransactionClient;

/**
 * Runs `fn` in a transaction restricted by PostgreSQL row-level security to one
 * business. Role and setting are LOCAL, so they vanish with the transaction and are
 * safe with connection pooling.
 */
export function tenantTx<T>(businessId: string, fn: (db: Tx) => Promise<T>, timeout = 30_000): Promise<T> {
  return systemDb.$transaction(
    async (db) => {
      await db.$executeRaw`SELECT set_config('app.business_id', ${businessId}, true)`;
      await db.$executeRawUnsafe("SET LOCAL ROLE abm_tenant");
      return fn(db);
    },
    { maxWait: 10_000, timeout },
  );
}
