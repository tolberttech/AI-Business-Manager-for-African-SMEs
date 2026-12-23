"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { decideAction, deleteConversation, generateInsight, getConversation, type ChatAction, type ChatMessage } from "../ai/assistant";
import { scheduleChange, startCheckout } from "../billing/service";
import { requirePermission, withTenant } from "../context";
import { AppError } from "../errors";
import { reportError } from "../log";
import { rateLimit } from "../rate-limit";
import { createDemoWorkspace } from "../services/demo";
import { acceptInvitation, BusinessInput, createBusiness, search, type Hit } from "../services/workspace";
import { authenticate, requireUser } from "../session";
import { saveUpload } from "../storage";
import { MUTATIONS, type MutationName, type Outcome } from "./registry";

export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string; fields?: Record<string, string>; upgrade?: boolean };

/** Turns expected failures into messages and hides the details of unexpected ones. */
async function guard<T extends object>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, ...(await fn()) };
  } catch (e) {
    if (e instanceof AppError) return { ok: false, error: e.message, upgrade: e.code === "plan_limit" };
    if (e instanceof z.ZodError) {
      const fields = Object.fromEntries(e.issues.map((i) => [i.path.join("."), i.message.startsWith("Invalid") ? "This is required" : i.message]));
      return { ok: false, error: "Please check the highlighted fields.", fields };
    }
    if (typeof (e as { digest?: string } | null)?.digest === "string") throw e; // Next.js redirects
    await reportError(e, { source: "action" });
    return { ok: false, error: "Something went wrong on our side. Nothing was saved. Please try again." };
  }
}
const str = (s: unknown, max = 80) => z.string().max(max).parse(s);
const inTenant = async <T>(slug: string, fn: Parameters<typeof withTenant<T>>[1]) => withTenant(await authenticate(str(slug)), fn);
const refresh = (slug: string) => revalidatePath(`/b/${slug}`, "layout");

export async function mutate(slug: string, name: MutationName, input: unknown): Promise<Result<Outcome>> {
  return guard(async () => {
    const actor = await authenticate(str(slug));
    await rateLimit(`mutate:${actor.userId}`, 120, 60);
    if (!Object.hasOwn(MUTATIONS, name)) throw new AppError("Unknown action.");
    const m = MUTATIONS[name];
    const data = m.schema.parse(input) as never;
    const out = await withTenant(actor, (ctx) => m.run(ctx, data));
    refresh(slug);
    return { ...out, go: out.go && `/b/${slug}/${out.go}` };
  });
}

export async function uploadFile(slug: string, form: FormData): Promise<Result<{ id: string; name: string }>> {
  return guard(async () => {
    const actor = await authenticate(str(slug));
    await rateLimit(`upload:${actor.userId}`, 30, 600);
    const file = form.get("file");
    if (!(file instanceof File) || !file.size) throw new AppError("Choose a file.");
    const logo = form.get("purpose") === "logo";
    const row = await withTenant(actor, async (ctx) => {
      requirePermission(ctx, logo ? "settings.manage" : "finance.manage");
      const f = await saveUpload(ctx, file, logo ? "image" : "any");
      if (logo) await ctx.db.business.update({ where: { id: ctx.businessId }, data: { logoFileId: f.id } });
      return f;
    });
    if (logo) refresh(slug);
    return { id: row.id, name: row.name };
  });
}

export async function globalSearch(slug: string, q: string): Promise<Hit[]> {
  const actor = await authenticate(str(slug));
  await rateLimit(`search:${actor.userId}`, 120, 60);
  return withTenant(actor, (ctx) => search(ctx, str(q, 200).slice(0, 80)));
}

export async function newBusiness(input: unknown): Promise<Result<{ go: string }>> {
  return guard(async () => ({ go: `/b/${(await createBusiness(await requireUser(), BusinessInput.parse(input))).slug}` }));
}
export async function newDemo(): Promise<Result<{ go: string }>> {
  return guard(async () => ({ go: `/b/${await createDemoWorkspace(await requireUser())}` }));
}
export async function acceptInvite(token: string): Promise<Result<{ go: string }>> {
  return guard(async () => ({ go: `/b/${await acceptInvitation(str(token, 200), await requireUser())}` }));
}

export async function loadConversation(slug: string, id: string): Promise<Result<{ messages: ChatMessage[] }>> {
  return guard(async () => ({ messages: await inTenant(slug, (ctx) => getConversation(ctx, str(id))) }));
}
export async function removeConversation(slug: string, id: string): Promise<Result> {
  return guard(async () => { await inTenant(slug, (ctx) => deleteConversation(ctx, str(id))); refresh(slug); return {}; });
}
export async function decide(slug: string, id: string, approve: boolean): Promise<Result<{ action: ChatAction }>> {
  return guard(async () => {
    const action = await decideAction(await authenticate(str(slug)), str(id), approve === true);
    refresh(slug);
    return { action };
  });
}
export async function newInsight(slug: string): Promise<Result<{ message: string }>> {
  return guard(async () => { await generateInsight(await authenticate(str(slug))); refresh(slug); return { message: "Recommendations updated" }; });
}

const zPlan = z.enum(["FREE", "STARTER", "PROFESSIONAL", "BUSINESS"]);
export async function checkout(slug: string, plan: string, provider: string): Promise<Result<{ url: string | null }>> {
  return guard(async () => {
    const user = await requireUser();
    const actor = await authenticate(str(slug));
    await rateLimit(`checkout:${actor.businessId}`, 10, 600);
    const url = await withTenant(actor, (ctx) => startCheckout(ctx, zPlan.parse(plan), str(provider, 20), user.email));
    if (!url) refresh(slug);
    return { url };
  });
}
export async function changeAtPeriodEnd(slug: string, plan: string): Promise<Result<{ message: string }>> {
  return guard(async () => { await inTenant(slug, (ctx) => scheduleChange(ctx, zPlan.parse(plan))); refresh(slug); return { message: "Your plan change is saved" }; });
}
