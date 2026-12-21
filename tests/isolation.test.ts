import { beforeAll, describe, expect, it } from "vitest";
import { systemDb, tenantTx } from "@/server/db";
import * as crm from "@/server/services/crm";
import * as fin from "@/server/services/finance";
import * as inv from "@/server/services/inventory";
import * as sales from "@/server/services/sales";
import { acceptInvitation, changeRole, inviteMember, removeMember, search } from "@/server/services/workspace";
import { addDays } from "@/lib/dates";
import { day, makeBusiness, makeUser } from "./helpers";

type B = Awaited<ReturnType<typeof makeBusiness>>;
let a: B, b: B, custA: string, invA: string;
const items = [{ description: "x", quantity: 1, unitPrice: 10 }];
beforeAll(async () => {
  [a, b] = await Promise.all([makeBusiness(), makeBusiness()]);
  custA = (await a.as((c) => crm.createCustomer(c, { name: "Secret Client" }))).id;
  invA = (await a.as((c) => sales.createInvoice(c, { type: "INVOICE", customerId: custA, issueDate: day(), items, discount: 0, taxRate: 0, draft: false }))).id;
});

describe("tenant isolation", () => {
  it("every table with a businessId has row-level security", async () => {
    const rows = await systemDb.$queryRaw<{ relname: string }[]>`
      SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace JOIN information_schema.columns col ON col.table_name = c.relname AND col.table_schema = n.nspname
      WHERE n.nspname = 'public' AND col.column_name = 'businessId' AND c.relkind = 'r' AND (NOT c.relrowsecurity OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid))`;
    expect(rows).toEqual([]);
  });
  it("hides another tenant's rows even from unfiltered and raw queries", async () => {
    await b.as(async (c) => {
      expect(await c.db.customer.findMany()).toEqual([]);
      expect(await c.db.$queryRaw`SELECT * FROM "Invoice"`).toEqual([]);
      expect(await c.db.business.count()).toBe(1);
      expect(await c.db.membership.count()).toBe(1);
      expect((await c.db.customer.updateMany({ data: { name: "hacked" } })).count).toBe(0);
      expect((await c.db.customer.deleteMany()).count).toBe(0);
      expect(await search(c, "Secret")).toEqual([]);
    });
    expect((await systemDb.customer.findUniqueOrThrow({ where: { id: custA } })).name).toBe("Secret Client");
  });
  it("refuses to use another tenant's IDs", async () => {
    await expect(b.as((c) => sales.getInvoice(c, invA))).rejects.toThrow(/not found/);
    await expect(b.as((c) => sales.voidInvoice(c, invA))).rejects.toThrow(/not found/);
    await expect(b.as((c) => sales.recordPayment(c, { invoiceId: invA, amount: 1, date: day(), accountId: b.cash.id, method: "CASH" }))).rejects.toThrow(/not found/);
    await expect(a.as((c) => sales.recordPayment(c, { invoiceId: invA, amount: 1, date: day(), accountId: b.cash.id, method: "CASH" }))).rejects.toThrow(/not found/);
    await expect(b.as((c) => sales.createInvoice(c, { type: "INVOICE", customerId: custA, issueDate: day(), items, discount: 0, taxRate: 0, draft: false }))).rejects.toThrow(/not found/);
  });
  it("blocks writing rows for, or linking to, another tenant in the database itself", async () => {
    await expect(b.as((c) => c.db.customer.create({ data: { businessId: a.business.id, name: "x" } }))).rejects.toThrow(/row-level security/);
    await expect(b.as((c) => c.db.followUp.create({ data: { businessId: b.business.id, customerId: custA, dueDate: day(), note: "x" } }))).rejects.toThrow(/[Ff]oreign key/);
  });
  it("shows nothing without a tenant, and the role doesn't leak out of the transaction", async () => {
    expect(await tenantTx("", (db) => db.customer.count())).toBe(0);
    expect(await systemDb.customer.count()).toBeGreaterThan(0);
  });
  it("keeps audit history append-only and billing read-only for tenants", async () => {
    await expect(a.as((c) => c.db.auditLog.deleteMany())).rejects.toThrow(/permission denied/);
    await expect(a.as((c) => c.db.auditLog.updateMany({ data: { action: "x" } }))).rejects.toThrow(/permission denied/);
    await expect(a.as((c) => c.db.subscription.updateMany({ data: { plan: "BUSINESS" } }))).rejects.toThrow(/permission denied/);
    await expect(a.as((c) => c.db.$queryRaw`SELECT password FROM account`)).rejects.toThrow(/permission denied/);
    expect(await a.as((c) => c.db.auditLog.count({ where: { action: "invoice.create" } }))).toBe(1);
  });
});

describe("roles", () => {
  it("limits staff and accountants on the server", async () => {
    const rent = await a.cat("Rent");
    const spend = { kind: "EXPENSE" as const, accountId: a.cash.id, amount: 1, date: day(), categoryId: rent.id, description: "x" };
    await expect(a.as((c) => fin.recordTransaction(c, spend), "STAFF")).rejects.toThrow(/permission/);
    await expect(a.as((c) => fin.listAccounts(c), "STAFF")).rejects.toThrow(/permission/);
    await expect(a.as((c) => sales.voidInvoice(c, invA), "STAFF")).rejects.toThrow(/permission/);
    await expect(a.as((c) => inviteMember(c, { email: "x@y.co", role: "STAFF" }), "ACCOUNTANT")).rejects.toThrow(/permission/);
    await expect(a.as((c) => inviteMember(c, { email: "x@y.co", role: "OWNER" }), "MANAGER")).rejects.toThrow(/owner/);
  });
  it("invites by address, accepts once, and always keeps an owner", async () => {
    const guest = await makeUser("Guest"), other = await makeUser("Other");
    const { url } = await a.as((c) => inviteMember(c, { email: guest.email, role: "STAFF" }));
    const token = url.split("/").pop()!;
    await expect(acceptInvitation(token, other)).rejects.toThrow(/This invitation is for/);
    expect(await acceptInvitation(token, guest)).toBe(a.business.slug);
    await expect(acceptInvitation(token, guest)).rejects.toThrow(/expired or was already used/);
    const owner = await a.as((c) => c.db.membership.findFirstOrThrow({ where: { role: "OWNER" } }));
    await expect(a.as((c) => changeRole(c, owner.id, "STAFF"))).rejects.toThrow(/at least one owner/);
    await expect(a.as((c) => removeMember(c, owner.id))).rejects.toThrow(/at least one owner/);
    await expect(a.as((c) => removeMember(c, owner.id), "MANAGER")).rejects.toThrow(/owner/);
  });
});

describe("plan limits", () => {
  it("gates features and quantities by plan", async () => {
    const f = await makeBusiness("FREE");
    const quote = () => f.as((c) => sales.createInvoice(c, { type: "QUOTATION", issueDate: day(), items, discount: 0, taxRate: 0, draft: false }));
    await expect(f.as((c) => inv.createProduct(c, { name: "x", unit: "u", isService: false, salePrice: 1, costPrice: 1, openingQuantity: 0, reorderLevel: 0 }))).rejects.toThrow(/not included/);
    await expect(f.as((c) => inviteMember(c, { email: "x@y.co", role: "STAFF" }))).rejects.toThrow(/Upgrade/);
    for (let i = 0; i < 14; i++) await quote();
    const last = await Promise.allSettled([quote(), quote(), quote()]);
    expect(last.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  });
  it("drops access as soon as the subscription lapses", async () => {
    const s = await makeBusiness("PROFESSIONAL");
    await systemDb.subscription.update({ where: { businessId: s.business.id }, data: { currentPeriodEnd: addDays(new Date(), -4) } });
    expect(await s.as(async (c) => c.plan)).toBe("FREE");
  });
});
