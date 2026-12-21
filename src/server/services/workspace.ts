import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import type { Role } from "@/generated/prisma/client";
import { COUNTRIES } from "@/lib/countries";
import { addDays } from "@/lib/dates";
import { can, PLANS, TRIAL_DAYS, TRIAL_PLAN, type Permission, type RoleName } from "@/lib/permissions";
import { zBool, zCurrency, zEmail, zId, zPercent, zPhone, zText } from "@/lib/validation";
import { audit, lockRow, requireFeature, requirePermission, withTenant, type Ctx } from "../context";
import { systemDb } from "../db";
import { sendEmail } from "../email";
import { APP_URL } from "../env";
import { AppError, forbidden, notFound } from "../errors";
import { DEFAULT_CATEGORIES } from "./finance";

const zCountry = z.string().refine((c) => COUNTRIES.some((x) => x.code === c), "Choose a country");
const slugify = (s: string) => s.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "business";

export const BusinessInput = z.object({ name: zText(100), industry: zText(80).optional(), country: zCountry, currency: zCurrency });
export const MAX_BUSINESSES = 10;

/** System-level: the business doesn't exist yet, so there is no tenant to be restricted to. */
export async function createBusiness(user: { id: string; name: string }, input: z.infer<typeof BusinessInput>, isDemo = false) {
  const country = COUNTRIES.find((c) => c.code === input.country)!;
  return systemDb.$transaction(async (db) => {
    await db.$queryRaw`SELECT id FROM "user" WHERE id = ${user.id} FOR UPDATE`;
    const u = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    if ((await db.business.count({ where: { createdById: user.id } })) >= MAX_BUSINESSES) throw new AppError(`You can create up to ${MAX_BUSINESSES} businesses.`);
    if (isDemo && (await db.business.findFirst({ where: { createdById: user.id, isDemo: true } }))) throw new AppError("You already have a demo workspace.");
    const trial = !u.trialUsedAt && !isDemo; // one trial per person
    const b = await db.business.create({ data: { ...input, slug: `${slugify(input.name)}-${randomBytes(3).toString("hex")}`, timezone: country.timezone, isDemo, createdById: user.id } });
    await db.membership.create({ data: { businessId: b.id, userId: user.id, role: "OWNER" } });
    await db.subscription.create({
      data: isDemo
        ? { businessId: b.id, plan: "BUSINESS", status: "ACTIVE", provider: "demo", currentPeriodEnd: new Date("2099-01-01") }
        : trial
          ? { businessId: b.id, plan: TRIAL_PLAN, status: "TRIALING", trialEndsAt: addDays(new Date(), TRIAL_DAYS) }
          : { businessId: b.id },
    });
    if (trial) await db.user.update({ where: { id: user.id }, data: { trialUsedAt: new Date() } });
    await db.financialAccount.create({ data: { businessId: b.id, name: "Cash", type: "CASH", currency: b.currency } });
    await db.category.createMany({ data: (["INCOME", "EXPENSE"] as const).flatMap((type) => DEFAULT_CATEGORIES[type].map((name) => ({ businessId: b.id, type, name }))) });
    await db.auditLog.create({ data: { businessId: b.id, userId: user.id, actorName: user.name, action: "business.create", entity: "Business", entityId: b.id } });
    return b;
  });
}

export const SettingsInput = z.object({
  name: zText(100), industry: zText(80).optional(), address: zText(300).optional(), phone: zPhone.optional(), email: zEmail.optional(), taxId: zText(60).optional(),
  taxName: zText(30).default("VAT"), taxRate: zPercent.default(0), invoiceNotes: zText(1000).optional(), currency: zCurrency, timezone: zText(60),
});
export async function updateSettings(ctx: Ctx, i: z.infer<typeof SettingsInput>) {
  requirePermission(ctx, "settings.manage");
  try { new Intl.DateTimeFormat("en", { timeZone: i.timezone }); } catch { throw new AppError("Choose a valid time zone."); }
  if (i.currency !== ctx.business.currency) {
    const used = (await ctx.db.transaction.count()) + (await ctx.db.invoice.count()) + (await ctx.db.bill.count()) + (await ctx.db.product.count()) + (await ctx.db.employee.count()) + (await ctx.db.exchangeRate.count());
    if (used) throw new AppError("The currency cannot change once you have records, because past amounts would become wrong.");
    await ctx.db.financialAccount.updateMany({ where: { currency: ctx.business.currency }, data: { currency: i.currency } });
  }
  await ctx.db.business.update({ where: { id: ctx.businessId }, data: { ...i, industry: i.industry ?? null, address: i.address ?? null, phone: i.phone ?? null, email: i.email ?? null, taxId: i.taxId ?? null, invoiceNotes: i.invoiceNotes ?? null } });
  await audit(ctx, "settings.update", "Business", ctx.businessId);
}
export const AutomationInput = z.object({ autoPaymentReminders: zBool.default(false), weeklySummary: zBool.default(false) });
export async function updateAutomation(ctx: Ctx, i: z.infer<typeof AutomationInput>) {
  requirePermission(ctx, "settings.manage");
  requireFeature(ctx, "automation");
  await ctx.db.business.update({ where: { id: ctx.businessId }, data: i });
  await audit(ctx, "automation.update", "Business", ctx.businessId, i);
}

// ── Members ─────────────────────────────────────────────────────────────────

const RANK: Record<RoleName, number> = { OWNER: 3, MANAGER: 2, ACCOUNTANT: 1, STAFF: 0 };
const hash = (t: string) => createHash("sha256").update(t).digest("hex");
/** Only owners can grant or change owner and manager roles. */
function assertCanManage(ctx: Ctx, ...roles: Role[]) {
  if (ctx.role !== "OWNER" && roles.some((r) => RANK[r] >= RANK[ctx.role])) throw forbidden("Only an owner can manage this role.");
}
export const InviteInput = z.object({ email: zEmail, role: z.enum(["OWNER", "MANAGER", "ACCOUNTANT", "STAFF"]) });
export async function inviteMember(ctx: Ctx, input: z.infer<typeof InviteInput>) {
  requirePermission(ctx, "members.manage");
  assertCanManage(ctx, input.role);
  await lockRow(ctx, "Business", ctx.businessId);
  await assertSeat(ctx, true, input.email);
  if (await ctx.db.membership.findFirst({ where: { user: { email: input.email } } })) throw new AppError("This person is already on your team.");
  await ctx.db.invitation.deleteMany({ where: { email: input.email, acceptedAt: null } });
  const token = randomBytes(32).toString("base64url");
  const inv = await ctx.db.invitation.create({ data: { ...input, businessId: ctx.businessId, tokenHash: hash(token), expiresAt: addDays(new Date(), 7), invitedById: ctx.userId! } });
  await audit(ctx, "member.invite", "Invitation", inv.id, input);
  const url = `${APP_URL}/invite/${token}`;
  const sent = await sendEmail({ to: input.email, subject: `${ctx.name} invited you to ${ctx.business.name}`, text: `${ctx.name} invited you to join ${ctx.business.name} on AI Business Manager Africa. The invitation expires in 7 days.`, action: { label: "Accept invitation", url } });
  return { url, sent };
}
async function assertSeat(ctx: Ctx, countInvites: boolean, exceptEmail?: string) {
  const limit = PLANS[ctx.plan].limits.members;
  const n = (await ctx.db.membership.count()) + (countInvites ? await ctx.db.invitation.count({ where: { acceptedAt: null, expiresAt: { gt: new Date() }, NOT: { email: exceptEmail } } }) : 0);
  if (n >= limit) throw new AppError(`Your ${PLANS[ctx.plan].name} plan includes ${limit} team ${limit === 1 ? "member" : "members"}. Upgrade to add more.`, 402, "plan_limit");
}
export async function revokeInvitation(ctx: Ctx, id: string) {
  requirePermission(ctx, "members.manage");
  const r = await ctx.db.invitation.deleteMany({ where: { id, acceptedAt: null } });
  if (!r.count) throw notFound("Invitation");
  await audit(ctx, "member.invite_revoke", "Invitation", id);
}
export async function findInvitation(token: string) {
  return systemDb.invitation.findFirst({ where: { tokenHash: hash(token), acceptedAt: null, expiresAt: { gt: new Date() } }, include: { business: { select: { name: true, slug: true } } } });
}
export async function acceptInvitation(token: string, user: { id: string; name: string; email: string }) {
  const inv = await findInvitation(token);
  if (!inv) throw new AppError("This invitation has expired or was already used.");
  if (inv.email !== user.email.toLowerCase()) throw forbidden(`This invitation is for ${inv.email}. Sign in with that address.`);
  await withTenant({ businessId: inv.businessId, userId: user.id, name: user.name, role: inv.role, source: "SYSTEM" }, async (ctx) => {
    await lockRow(ctx, "Business", ctx.businessId);
    await assertSeat(ctx, false);
    const claimed = await ctx.db.invitation.updateMany({ where: { id: inv.id, acceptedAt: null }, data: { acceptedAt: new Date() } });
    if (!claimed.count) throw new AppError("This invitation was already used.");
    await ctx.db.membership.create({ data: { businessId: inv.businessId, userId: user.id, role: inv.role } });
    await audit(ctx, "member.join", "Membership", user.id, { role: inv.role });
  });
  return inv.business.slug;
}
export async function changeRole(ctx: Ctx, membershipId: string, role: Role) {
  requirePermission(ctx, "members.manage");
  await lockRow(ctx, "Business", ctx.businessId);
  const m = await ctx.db.membership.findUnique({ where: { id: membershipId } });
  if (!m) throw notFound("Team member");
  assertCanManage(ctx, m.role, role);
  if (m.role === "OWNER" && role !== "OWNER") await assertAnotherOwner(ctx);
  await ctx.db.membership.update({ where: { id: membershipId }, data: { role } });
  await audit(ctx, "member.role", "Membership", membershipId, { from: m.role, to: role });
}
export async function removeMember(ctx: Ctx, membershipId: string) {
  requirePermission(ctx, "members.manage");
  await lockRow(ctx, "Business", ctx.businessId);
  const m = await ctx.db.membership.findUnique({ where: { id: membershipId } });
  if (!m) throw notFound("Team member");
  if (m.userId !== ctx.userId) assertCanManage(ctx, m.role);
  if (m.role === "OWNER") await assertAnotherOwner(ctx);
  await ctx.db.employee.updateMany({ where: { userId: m.userId }, data: { userId: null } });
  await ctx.db.membership.delete({ where: { id: membershipId } });
  await audit(ctx, "member.remove", "Membership", membershipId, { role: m.role });
}
async function assertAnotherOwner(ctx: Ctx) {
  if ((await ctx.db.membership.count({ where: { role: "OWNER" } })) < 2) throw new AppError("A business needs at least one owner.");
}

// ── Documents, notifications, search ────────────────────────────────────────

export const DocumentInput = z.object({ type: z.enum(["LETTER", "MARKETING", "MESSAGE", "REPORT", "OTHER"]), title: zText(150), content: zText(20_000) });
export async function saveDocument(ctx: Ctx, { id, ...input }: z.infer<typeof DocumentInput> & { id?: string }) {
  requirePermission(ctx, "documents.manage");
  if (id && !(await ctx.db.document.findUnique({ where: { id } }))) throw notFound("Document");
  const d = id ? await ctx.db.document.update({ where: { id }, data: input }) : await ctx.db.document.create({ data: { ...input, businessId: ctx.businessId, createdById: ctx.userId } });
  await audit(ctx, id ? "document.update" : "document.create", "Document", d.id, { title: d.title });
  return d;
}
export async function deleteDocument(ctx: Ctx, id: string) {
  requirePermission(ctx, "documents.manage", "records.delete");
  const d = await ctx.db.document.findUnique({ where: { id } });
  if (!d) throw notFound("Document");
  await ctx.db.document.delete({ where: { id } });
  await audit(ctx, "document.delete", "Document", id, { title: d.title });
}

export async function listNotifications(ctx: Ctx) {
  const rows = await ctx.db.notification.findMany({ orderBy: { createdAt: "desc" }, take: 50 });
  return rows.filter((n) => can(ctx.role, n.permission as Permission)).slice(0, 25);
}
export async function markNotificationsRead(ctx: Ctx) {
  const ids = (await listNotifications(ctx)).filter((n) => !n.readAt).map((n) => n.id);
  await ctx.db.notification.updateMany({ where: { id: { in: ids } }, data: { readAt: new Date() } });
}

export interface Hit { type: string; title: string; subtitle: string; href: string }
export async function search(ctx: Ctx, raw: string): Promise<Hit[]> {
  const q = z.string().trim().max(80).parse(raw);
  if (q.length < 2) return [];
  const has = { contains: q, mode: "insensitive" as const };
  const base = `/b/${ctx.business.slug}`;
  const hits: Hit[] = [];
  if (can(ctx.role, "contacts.view")) {
    for (const c of await ctx.db.customer.findMany({ where: { archived: false, OR: [{ name: has }, { phone: has }, { email: has }] }, take: 5 })) hits.push({ type: "Customer", title: c.name, subtitle: c.phone ?? c.email ?? "", href: `${base}/customers/${c.id}` });
    for (const s of await ctx.db.supplier.findMany({ where: { archived: false, name: has }, take: 5 })) hits.push({ type: "Supplier", title: s.name, subtitle: s.phone ?? "", href: `${base}/suppliers/${s.id}` });
  }
  if (can(ctx.role, "sales.view")) for (const i of await ctx.db.invoice.findMany({ where: { OR: [{ number: has }, { customer: { name: has } }] }, include: { customer: true }, orderBy: { createdAt: "desc" }, take: 5 })) hits.push({ type: i.type === "QUOTATION" ? "Quotation" : i.type === "SALE" ? "Sale" : "Invoice", title: i.number, subtitle: i.customer?.name ?? "Walk-in customer", href: `${base}/sales/${i.id}` });
  if (can(ctx.role, "inventory.view")) for (const p of await ctx.db.product.findMany({ where: { archived: false, OR: [{ name: has }, { sku: has }] }, take: 5 })) hits.push({ type: "Product", title: p.name, subtitle: p.sku ?? "", href: `${base}/inventory/${p.id}` });
  if (can(ctx.role, "hr.view")) for (const e of await ctx.db.employee.findMany({ where: { name: has }, take: 5 })) hits.push({ type: "Employee", title: e.name, subtitle: e.jobTitle ?? "", href: `${base}/team/${e.id}` });
  if (can(ctx.role, "finance.view")) for (const t of await ctx.db.transaction.findMany({ where: { OR: [{ description: has }, { reference: has }] }, orderBy: { date: "desc" }, take: 5 })) hits.push({ type: "Transaction", title: t.description, subtitle: `${t.currency} ${t.amount.toFixed(2)}`, href: `${base}/money/transactions?q=${encodeURIComponent(q)}` });
  if (can(ctx.role, "documents.manage")) for (const d of await ctx.db.document.findMany({ where: { title: has }, take: 5 })) hits.push({ type: "Document", title: d.title, subtitle: d.type, href: `${base}/documents/${d.id}` });
  return hits;
}
export const IdInput = z.object({ id: zId });
