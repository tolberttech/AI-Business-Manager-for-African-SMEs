import "server-only";
import { z } from "zod";
import type { MovementType, Product } from "@/generated/prisma/client";
import { addDays, daysBetween } from "@/lib/dates";
import { averageCost, D, round2, sum, type Num } from "@/lib/money";
import { qty } from "@/lib/format";
import { PLANS } from "@/lib/permissions";
import { zBool, zCurrency, zDate, zId, zMoney, zMoney0, zQty, zText } from "@/lib/validation";
import { audit, lockRow, nextNumber, requireFeature, requirePermission, type Ctx } from "../context";
import { AppError, notFound } from "../errors";
import { payBill, rateFor } from "./finance";

export const ProductInput = z.object({
  name: zText(120), sku: zText(60).optional(), category: zText(60).optional(), unit: zText(20).default("unit"),
  isService: zBool.default(false), salePrice: zMoney0, costPrice: zMoney0.default(0),
  openingQuantity: z.coerce.number().min(0).max(1e9).default(0), reorderLevel: z.coerce.number().min(0).max(1e9).default(0), supplierId: zId.optional(),
});

async function checkRefs(ctx: Ctx, input: { sku?: string; supplierId?: string }, selfId?: string) {
  if (input.supplierId && !(await ctx.db.supplier.findUnique({ where: { id: input.supplierId } }))) throw notFound("Supplier");
  if (input.sku && (await ctx.db.product.findFirst({ where: { sku: input.sku, NOT: { id: selfId } } }))) throw new AppError("Another product already uses this SKU.");
}

export async function createProduct(ctx: Ctx, input: z.infer<typeof ProductInput>) {
  requirePermission(ctx, "inventory.manage");
  requireFeature(ctx, "inventory");
  await lockRow(ctx, "Business", ctx.businessId);
  const limit = PLANS[ctx.plan].limits.products;
  if (limit !== null && (await ctx.db.product.count({ where: { archived: false } })) >= limit) {
    throw new AppError(`Your ${PLANS[ctx.plan].name} plan includes ${limit} products. Upgrade to add more.`, 402, "plan_limit");
  }
  await checkRefs(ctx, input);
  const { openingQuantity, ...data } = input;
  const p = await ctx.db.product.create({ data: { ...data, businessId: ctx.businessId } });
  if (openingQuantity > 0 && !data.isService) await moveStock(ctx, { productId: p.id, type: "OPENING", quantity: openingQuantity, unitCost: data.costPrice, date: ctx.today, note: "Opening stock" });
  await audit(ctx, "product.create", "Product", p.id, { name: p.name, openingQuantity });
  return p;
}

export const ProductUpdate = ProductInput.omit({ openingQuantity: true, costPrice: true, isService: true }).extend({ id: zId });
export async function updateProduct(ctx: Ctx, { id, ...input }: z.infer<typeof ProductUpdate>) {
  requirePermission(ctx, "inventory.manage");
  const before = await ctx.db.product.findUnique({ where: { id } });
  if (!before) throw notFound("Product");
  await checkRefs(ctx, input, id);
  const p = await ctx.db.product.update({ where: { id }, data: { ...input, sku: input.sku ?? null, category: input.category ?? null, supplierId: input.supplierId ?? null } });
  await audit(ctx, "product.update", "Product", id, { name: p.name, oldPrice: before.salePrice.toString(), newPrice: p.salePrice.toString() });
  return p;
}

export async function archiveProduct(ctx: Ctx, id: string) {
  requirePermission(ctx, "inventory.manage", "records.delete");
  const p = await ctx.db.product.findUnique({ where: { id } });
  if (!p) throw notFound("Product");
  if (!p.quantity.isZero()) throw new AppError("Adjust the stock to zero before removing this product.");
  await ctx.db.product.update({ where: { id }, data: { archived: true, sku: null } });
  await audit(ctx, "product.archive", "Product", id, { name: p.name });
}

interface Move { productId: string; type: MovementType; quantity: Num; unitCost?: Num; date: Date; reference?: string; note?: string }
/** The only function that changes stock. Incoming goods update the weighted-average cost. */
export async function moveStock(ctx: Ctx, m: Move): Promise<Product> {
  await lockRow(ctx, "Product", m.productId);
  const p = await ctx.db.product.findUnique({ where: { id: m.productId } });
  if (!p) throw notFound("Product");
  if (p.isService) return p;
  const q = D(m.quantity);
  const after = p.quantity.plus(q);
  if (after.isNegative()) throw new AppError(`Not enough stock: ${p.name} has ${qty(p.quantity)} ${p.unit} left.`);
  const unitCost = m.unitCost !== undefined ? D(m.unitCost) : p.costPrice;
  const costPrice = q.isPositive() && m.unitCost !== undefined ? averageCost(p.quantity, p.costPrice, q, unitCost) : p.costPrice;
  await ctx.db.stockMovement.create({ data: { businessId: ctx.businessId, productId: p.id, type: m.type, quantity: q, unitCost, balanceAfter: after, reference: m.reference, note: m.note, date: m.date, createdById: ctx.userId } });
  return ctx.db.product.update({ where: { id: p.id }, data: { quantity: after, costPrice } });
}

export const AdjustInput = z.object({
  productId: zId, countedQuantity: z.coerce.number().min(0).max(1e9).describe("The actual quantity counted on the shelf"), note: zText(200),
});
export async function adjustStock(ctx: Ctx, input: z.infer<typeof AdjustInput>) {
  requirePermission(ctx, "inventory.manage");
  requireFeature(ctx, "inventory");
  await lockRow(ctx, "Product", input.productId);
  const p = await ctx.db.product.findUnique({ where: { id: input.productId } });
  if (!p || p.isService) throw notFound("Product");
  const diff = D(input.countedQuantity).minus(p.quantity);
  if (diff.isZero()) throw new AppError(`Stock is already ${qty(p.quantity)}.`);
  const u = await moveStock(ctx, { productId: p.id, type: "ADJUSTMENT", quantity: diff, date: ctx.today, note: input.note });
  await audit(ctx, "stock.adjust", "Product", p.id, { name: p.name, from: p.quantity.toString(), to: u.quantity.toString(), note: input.note });
  return u;
}

export const ReceiveInput = z.object({
  productId: zId, quantity: zQty, unitCost: zMoney0.describe("Cost per unit in the business currency"), date: zDate, supplierId: zId.optional(),
  payment: z.enum(["PAID", "OWED", "NONE"]).describe("PAID: paid now from accountId. OWED: creates a supplier bill. NONE: no money involved"),
  accountId: zId.optional(),
});
export async function receiveStock(ctx: Ctx, input: z.infer<typeof ReceiveInput>) {
  requirePermission(ctx, "inventory.manage");
  requireFeature(ctx, "inventory");
  if (input.date > ctx.today) throw new AppError("The date cannot be in the future.");
  if (input.payment === "PAID" && !input.accountId) throw new AppError("Choose the account you paid from.");
  await checkRefs(ctx, input);
  const total = round2(D(input.quantity).times(input.unitCost));
  const existing = await ctx.db.product.findUnique({ where: { id: input.productId } });
  if (!existing || existing.isService) throw notFound("Product");
  let reference: string | undefined;
  if (input.payment !== "NONE" && total.gt(0)) {
    const bill = await ctx.db.bill.create({
      data: { businessId: ctx.businessId, number: await nextNumber(ctx, "BIL"), supplierId: input.supplierId, isInventory: true, description: `Stock: ${qty(D(input.quantity))} × ${existing.name}`, billDate: input.date, currency: ctx.business.currency, total },
    });
    reference = bill.number;
    if (input.payment === "PAID") await payBill(ctx, { billId: bill.id, accountId: input.accountId!, amount: total.toNumber(), date: input.date });
  }
  const p = await moveStock(ctx, { productId: input.productId, type: "RECEIVED", quantity: input.quantity, unitCost: input.unitCost, date: input.date, reference });
  await audit(ctx, "stock.receive", "Product", p.id, { name: p.name, quantity: input.quantity, unitCost: input.unitCost, payment: input.payment });
  return p;
}

// ── Purchase orders ─────────────────────────────────────────────────────────

export const PurchaseOrderInput = z.object({
  supplierId: zId, orderDate: zDate, expectedDate: zDate.optional(), currency: zCurrency.optional(), notes: zText(500).optional(),
  items: z.array(z.object({ productId: zId, quantity: zQty, unitCost: zMoney })).min(1, "Add at least one product").max(100),
});
export async function createPurchaseOrder(ctx: Ctx, input: z.infer<typeof PurchaseOrderInput>) {
  requirePermission(ctx, "inventory.manage");
  requireFeature(ctx, "purchasing");
  const { items, ...data } = input;
  if (!(await ctx.db.supplier.findUnique({ where: { id: data.supplierId } }))) throw notFound("Supplier");
  const products = await ctx.db.product.findMany({ where: { id: { in: items.map((i) => i.productId) }, isService: false, archived: false } });
  if (new Set(items.map((i) => i.productId)).size !== items.length) throw new AppError("Each product can appear only once in an order.");
  if (products.length !== items.length) throw notFound("Product");
  const currency = data.currency ?? ctx.business.currency;
  const total = sum(items.map((i) => round2(D(i.quantity).times(i.unitCost))));
  const po = await ctx.db.purchaseOrder.create({
    data: { ...data, businessId: ctx.businessId, number: await nextNumber(ctx, "PO"), currency, exchangeRate: await rateFor(ctx, currency, data.orderDate), total, createdById: ctx.userId },
  });
  await ctx.db.purchaseOrderItem.createMany({ data: items.map((i, position) => ({ ...i, position, businessId: ctx.businessId, orderId: po.id })) });
  await audit(ctx, "purchase_order.create", "PurchaseOrder", po.id, { number: po.number, total: total.toString(), currency });
  return po;
}

/** Receives everything still outstanding, or the given quantities, and raises a bill for it. */
export const ReceivePOInput = z.object({
  orderId: zId, date: zDate, dueDate: zDate.optional(),
  items: z.array(z.object({ itemId: zId, quantity: z.coerce.number().min(0).max(1e9) })).optional(),
});
export async function receivePurchaseOrder(ctx: Ctx, input: z.infer<typeof ReceivePOInput>) {
  requirePermission(ctx, "inventory.manage");
  requireFeature(ctx, "purchasing");
  if (input.date > ctx.today) throw new AppError("The date cannot be in the future.");
  await lockRow(ctx, "PurchaseOrder", input.orderId);
  const po = await ctx.db.purchaseOrder.findUnique({ where: { id: input.orderId }, include: { items: { orderBy: { position: "asc" } } } });
  if (!po) throw notFound("Purchase order");
  if (po.status === "RECEIVED" || po.status === "CANCELLED") throw new AppError(`This order is already ${po.status.toLowerCase()}.`);
  const lines = po.items.map((i) => ({ i, q: input.items ? D(input.items.find((x) => x.itemId === i.id)?.quantity) : i.quantity.minus(i.received) })).filter((l) => l.q.gt(0));
  if (!lines.length) throw new AppError("Enter at least one quantity received.");
  const rate = await rateFor(ctx, po.currency, input.date);
  for (const { i, q } of lines) {
    if (i.received.plus(q).gt(i.quantity)) throw new AppError("You cannot receive more than was ordered.");
    await moveStock(ctx, { productId: i.productId, type: "RECEIVED", quantity: q, unitCost: i.unitCost.times(rate).toDecimalPlaces(4), date: input.date, reference: po.number });
    await ctx.db.purchaseOrderItem.update({ where: { id: i.id }, data: { received: { increment: q } } });
  }
  const bill = await ctx.db.bill.create({
    data: {
      businessId: ctx.businessId, number: await nextNumber(ctx, "BIL"), supplierId: po.supplierId, purchaseOrderId: po.id, isInventory: true,
      description: `Goods received on ${po.number}`, billDate: input.date, dueDate: input.dueDate, currency: po.currency, exchangeRate: rate,
      total: sum(lines.map(({ i, q }) => round2(q.times(i.unitCost)))),
    },
  });
  const left = po.items.some((i) => i.received.plus(D(lines.find((l) => l.i.id === i.id)?.q)).lt(i.quantity));
  await ctx.db.purchaseOrder.update({ where: { id: po.id }, data: { status: left ? "PARTIAL" : "RECEIVED" } });
  await audit(ctx, "purchase_order.receive", "PurchaseOrder", po.id, { number: po.number, bill: bill.number });
  return bill;
}

export async function cancelPurchaseOrder(ctx: Ctx, id: string) {
  requirePermission(ctx, "inventory.manage", "records.delete");
  await lockRow(ctx, "PurchaseOrder", id);
  const po = await ctx.db.purchaseOrder.findUnique({ where: { id } });
  if (!po) throw notFound("Purchase order");
  if (po.status !== "ORDERED") throw new AppError("Only orders with nothing received can be cancelled.");
  await ctx.db.purchaseOrder.update({ where: { id }, data: { status: "CANCELLED" } });
  await audit(ctx, "purchase_order.cancel", "PurchaseOrder", id, { number: po.number });
}

// ── Analysis ────────────────────────────────────────────────────────────────

export async function listProducts(ctx: Ctx, q?: string) {
  requirePermission(ctx, "inventory.view");
  return ctx.db.product.findMany({
    where: { archived: false, ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { sku: { contains: q, mode: "insensitive" } }, { category: { contains: q, mode: "insensitive" } }] } : {}) },
    include: { supplier: { select: { name: true } } }, orderBy: { name: "asc" }, take: 500,
  });
}

export async function inventorySummary(ctx: Ctx) {
  requirePermission(ctx, "inventory.view");
  const ps = await ctx.db.product.findMany({ where: { archived: false, isService: false } });
  const low = ps.filter((p) => p.reorderLevel.gt(0) && p.quantity.lte(p.reorderLevel));
  return {
    products: ps.length,
    value: sum(ps.map((p) => round2(p.quantity.times(p.costPrice)))),
    retailValue: sum(ps.map((p) => round2(p.quantity.times(p.salePrice)))),
    lowStock: low.sort((a, b) => a.quantity.minus(b.quantity).toNumber()),
    outOfStock: ps.filter((p) => p.quantity.isZero()).length,
  };
}

export type Speed = "FAST" | "NORMAL" | "SLOW" | "NOT_SELLING" | "NEW";
/**
 * Speed is judged by how long current stock would last at the pace of the last `days` days:
 * under 30 days is fast, over 120 is slow. Products added in the last 30 days are "new".
 */
export async function stockMovementAnalysis(ctx: Ctx, days = 90) {
  requirePermission(ctx, "inventory.view");
  const since = addDays(ctx.today, -days);
  const ps = await ctx.db.product.findMany({ where: { archived: false, isService: false }, orderBy: { name: "asc" } });
  const sold = await ctx.db.stockMovement.groupBy({ by: ["productId"], where: { type: { in: ["SOLD", "RETURNED"] }, date: { gt: since } }, _sum: { quantity: true } });
  const map = new Map(sold.map((s) => [s.productId, D(s._sum.quantity).neg()]));
  return ps.map((p) => {
    const units = map.get(p.id) ?? D(0);
    const age = Math.max(1, Math.min(days, daysBetween(p.createdAt, addDays(ctx.today, 1))));
    const daily = units.div(age);
    const daysLeft = units.gt(0) ? p.quantity.div(daily).toDecimalPlaces(0).toNumber() : null;
    const speed: Speed = units.lte(0) ? (age < 30 ? "NEW" : "NOT_SELLING") : daysLeft! < 30 ? "FAST" : daysLeft! > 120 ? "SLOW" : "NORMAL";
    return { id: p.id, name: p.name, unit: p.unit, quantity: p.quantity, value: round2(p.quantity.times(p.costPrice)), unitsSold: units, daysLeft, speed };
  }).sort((a, b) => b.unitsSold.minus(a.unitsSold).toNumber());
}
