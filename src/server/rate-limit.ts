import "server-only";
import { systemDb } from "./db";
import { AppError } from "./errors";

/** Fixed-window limiter in PostgreSQL, so it holds across serverless instances. */
export async function rateLimit(key: string, max: number, windowSeconds: number) {
  const rows = await systemDb.$queryRaw<{ count: number }[]>`
    INSERT INTO "RateLimit" (key, count, "resetAt")
    VALUES (${key}, 1, now() at time zone 'utc' + make_interval(secs => ${windowSeconds}))
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN "RateLimit"."resetAt" < now() at time zone 'utc' THEN 1 ELSE "RateLimit".count + 1 END,
      "resetAt" = CASE WHEN "RateLimit"."resetAt" < now() at time zone 'utc' THEN EXCLUDED."resetAt" ELSE "RateLimit"."resetAt" END
    RETURNING count`;
  if ((rows[0]?.count ?? 0) > max) throw new AppError("Too many requests. Please wait a moment and try again.", 429, "rate_limit");
}
