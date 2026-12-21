import "server-only";
import { z } from "zod";
import { D, round2, sum } from "@/lib/money";
import { zDate, zEmail, zId, zMoney0, zPhone, zText } from "@/lib/validation";
import { audit, requirePermission, type Ctx } from "../context";
import { AppError, notFound } from "../errors";
import { customerBalance, OPEN } from "./sales";

const Contact = { name: zText(120), email: zEmail.optional(), phone: zPhone.optional(), address: zText(300).optional(), notes: zText(1000).optional() };
export const CustomerInput = z.object({ ...Contact, creditLimit: zMoney0.optional() });
export const CustomerUpdate = CustomerInput.extend({ id: zId });
export const SupplierInput = z.object(Contact);
export const SupplierUpdate = SupplierInput.extend({ id: zId });

export async function createCustomer(ctx: Ctx, input: z.infer<typeof CustomerInput>) {
  requirePermission(ctx, "contacts.manage");
  const c = await ctx.db.customer.create({ data: { ...input, businessId: ctx.businessId } });
  await audit(ctx, "customer.create", "Customer", c.id, { name: c.name });
  return c;
}
export async function updateCustomer(ctx: Ctx, { id, ...i }: z.infer<typeof CustomerUpdate>) {
  requirePermission(ctx, "contacts.manage");
  if (!(await ctx.db.customer.findUnique({ where: { id } }))) throw notFound("Customer");
  const c = await ctx.db.customer.update({ where: { id }, data: { name: i.name, email: i.email ?? null, phone: i.phone ?? null, address: i.address ?? null, notes: i.notes ?? null, creditLimit: i.creditLimit ?? null } });
  await audit(ctx, "customer.update", "Customer", id, { name: c.name });
  return c;
}
export async function archiveCustomer(ctx: Ctx, id: string) {
  requirePermission(ctx, "contacts.manage", "records.delete");
  const c = await ctx.db.customer.findUnique({ where: { id } });
  if (!c) throw notFound("Customer");
  if ((await customerBalance(ctx, id)).gt(0)) throw new AppError("This customer still owes you money.");
  await ctx.db.customer.update({ where: { id }, data: { archived: true } });
  await audit(ctx, "customer.archive", "Customer", id, { name: c.name });
}
export async function listCustomers(ctx: Ctx, q?: string) {
  requirePermission(ctx, "contacts.view");
  const rows = await ctx.db.customer.findMany({ where: { archived: false, ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { phone: { contains: q } }, { email: { contains: q, mode: "insensitive" } }] } : {}) }, orderBy: { name: "asc" }, take: 500 });
  const open = await ctx.db.invoice.findMany({ where: { ...OPEN, customerId: { in: rows.map((r) => r.id) } }, select: { customerId: true, total: true, amountPaid: true, exchangeRate: true } });
  return rows.map((r) => ({ ...r, balance: sum(open.filter((o) => o.customerId === r.id).map((o) => round2(o.total.minus(o.amountPaid).times(o.exchangeRate)))) }));
}

export async function createSupplier(ctx: Ctx, input: z.infer<typeof SupplierInput>) {
  requirePermission(ctx, "contacts.manage");
  const s = await ctx.db.supplier.create({ data: { ...input, businessId: ctx.businessId } });
  await audit(ctx, "supplier.create", "Supplier", s.id, { name: s.name });
  return s;
}
export async function updateSupplier(ctx: Ctx, { id, ...i }: z.infer<typeof SupplierUpdate>) {
  requirePermission(ctx, "contacts.manage");
  if (!(await ctx.db.supplier.findUnique({ where: { id } }))) throw notFound("Supplier");
  const s = await ctx.db.supplier.update({ where: { id }, data: { name: i.name, email: i.email ?? null, phone: i.phone ?? null, address: i.address ?? null, notes: i.notes ?? null } });
  await audit(ctx, "supplier.update", "Supplier", id, { name: s.name });
  return s;
}
export async function archiveSupplier(ctx: Ctx, id: string) {
  requirePermission(ctx, "contacts.manage", "records.delete");
  const s = await ctx.db.supplier.findUnique({ where: { id }, include: { bills: { where: { voidedAt: null } } } });
  if (!s) throw notFound("Supplier");
  if (s.bills.some((b) => b.amountPaid.lt(b.total))) throw new AppError("You still owe this supplier money.");
  await ctx.db.supplier.update({ where: { id }, data: { archived: true } });
  await audit(ctx, "supplier.archive", "Supplier", id, { name: s.name });
}
export async function listSuppliers(ctx: Ctx, q?: string) {
  requirePermission(ctx, "contacts.view");
  const rows = await ctx.db.supplier.findMany({ where: { archived: false, ...(q ? { name: { contains: q, mode: "insensitive" } } : {}) }, include: { bills: { where: { voidedAt: null } }, _count: { select: { purchaseOrders: true } } }, orderBy: { name: "asc" }, take: 500 });
  return rows.map(({ bills, ...r }) => ({ ...r, owed: sum(bills.map((b) => round2(b.total.minus(b.amountPaid).times(b.exchangeRate)))), purchased: sum(bills.map((b) => round2(D(b.total).times(b.exchangeRate)))) }));
}

export const FollowUpInput = z.object({ customerId: zId, dueDate: zDate, note: zText(500) });
export async function createFollowUp(ctx: Ctx, input: z.infer<typeof FollowUpInput>) {
  requirePermission(ctx, "contacts.manage");
  if (!(await ctx.db.customer.findUnique({ where: { id: input.customerId } }))) throw notFound("Customer");
  const f = await ctx.db.followUp.create({ data: { ...input, businessId: ctx.businessId } });
  await audit(ctx, "follow_up.create", "FollowUp", f.id, { note: input.note });
  return f;
}
export async function completeFollowUp(ctx: Ctx, id: string) {
  requirePermission(ctx, "contacts.manage");
  const r = await ctx.db.followUp.updateMany({ where: { id, doneAt: null }, data: { doneAt: new Date() } });
  if (!r.count) throw notFound("Follow-up");
  await audit(ctx, "follow_up.complete", "FollowUp", id);
}
