import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { notFound as nextNotFound, redirect } from "next/navigation";
import { auth } from "./auth";
import { systemDb } from "./db";
import { AppError, forbidden } from "./errors";
import { withTenant, type Actor, type Ctx } from "./context";

export const getUser = cache(async () => {
  const s = await auth.api.getSession({ headers: await headers() });
  return s?.user ?? null;
});

export async function requireUser() {
  const u = await getUser();
  if (!u) redirect("/login");
  return u;
}

export async function requireAdmin() {
  const u = await requireUser();
  // Read the flag from the database so revoking admin takes effect immediately.
  const row = await systemDb.user.findUnique({ where: { id: u.id }, select: { isPlatformAdmin: true } });
  if (!row?.isPlatformAdmin) nextNotFound();
  return u;
}

/** Resolves a workspace slug to an Actor, only if the signed-in user is a member. */
export const getActor = cache(async (slug: string): Promise<Actor | null> => {
  const u = await getUser();
  if (!u) return null;
  const m = await systemDb.membership.findFirst({ where: { userId: u.id, business: { slug } }, select: { businessId: true, role: true } });
  return m ? { businessId: m.businessId, userId: u.id, name: u.name, role: m.role, source: "WEB" } : null;
});

/** For actions and route handlers. */
export async function authenticate(slug: string): Promise<Actor> {
  if (!(await getUser())) throw new AppError("Please sign in again.", 401, "forbidden");
  const a = await getActor(slug);
  if (!a) throw forbidden("You don't have access to this business.");
  return a;
}

/** For pages: sends visitors to sign-in and shows 404 for other people's workspaces. */
export async function pageCtx<T>(slug: string, fn: (ctx: Ctx) => Promise<T>): Promise<T> {
  await requireUser();
  const a = await getActor(slug);
  if (!a) nextNotFound();
  return withTenant(a, fn);
}

export const listMyBusinesses = cache(async (userId: string) =>
  systemDb.membership.findMany({
    where: { userId },
    select: { role: true, business: { select: { id: true, slug: true, name: true, isDemo: true, currency: true } } },
    orderBy: { createdAt: "asc" },
  }),
);
