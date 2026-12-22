import "server-only";
import { hasFeature } from "@/lib/permissions";
import type { Ctx } from "./context";
import { accountOptions, latestRates } from "./services/finance";

/** Plain, serialisable choices for forms. Balances and costs are never included. */
export const customerOpts = async (c: Ctx) => (await c.db.customer.findMany({ where: { archived: false }, select: { id: true, name: true }, orderBy: { name: "asc" } })).map((x) => ({ value: x.id, label: x.name }));
export const supplierOpts = async (c: Ctx) => (await c.db.supplier.findMany({ where: { archived: false }, select: { id: true, name: true }, orderBy: { name: "asc" } })).map((x) => ({ value: x.id, label: x.name }));
export const accountOpts = async (c: Ctx) => (await accountOptions(c)).map((a) => ({ value: a.id, label: `${a.name} (${a.currency})`, type: a.type as string, currency: a.currency }));
export const categoryOpts = async (c: Ctx, type: "INCOME" | "EXPENSE") => (await c.db.category.findMany({ where: { type }, orderBy: { name: "asc" } })).map((x) => ({ value: x.id, label: x.name }));
export const employeeOpts = async (c: Ctx) => (await c.db.employee.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } })).map((x) => ({ value: x.id, label: x.name }));
export const productOpts = async (c: Ctx, stockOnly = false) =>
  hasFeature(c.plan, "inventory")
    ? (await c.db.product.findMany({ where: { archived: false, ...(stockOnly ? { isService: false } : {}) }, orderBy: { name: "asc" } })).map((p) => ({ id: p.id, name: p.name, price: Number(p.salePrice), stock: p.isService ? null : Number(p.quantity), unit: p.unit }))
    : [];
/** The business currency plus any with an exchange rate. */
export const currencyOpts = async (c: Ctx) => (hasFeature(c.plan, "finance_full") ? [...(await latestRates(c)).keys()] : [c.business.currency]).map((x) => ({ value: x, label: x }));
export const METHODS = [{ value: "CASH", label: "Cash" }, { value: "MOBILE_MONEY", label: "Mobile money" }, { value: "BANK_TRANSFER", label: "Bank transfer" }, { value: "OTHER", label: "Other" }];
export const loginOpts = async (c: Ctx) => (await c.db.membership.findMany({ include: { user: { select: { id: true, name: true } } } })).map((m) => ({ value: m.user.id, label: m.user.name }));
