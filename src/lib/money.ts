import { Prisma } from "@/generated/prisma/client";

/** All money maths uses decimals; floats never touch a stored amount. */
export const Decimal = Prisma.Decimal;
export type Decimal = Prisma.Decimal;
export type Num = Prisma.Decimal | string | number;

export const D = (n: Num | null | undefined) => new Decimal(n ?? 0);
export const round2 = (n: Num) => D(n).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
export const sum = (ns: (Num | null | undefined)[]) => ns.reduce<Decimal>((a, n) => a.plus(D(n)), D(0));

export interface LineInput {
  quantity: Num;
  unitPrice: Num;
}

/** Line totals are rounded individually, then discount, then tax on the discounted amount. */
export function computeTotals(lines: LineInput[], discount: Num = 0, taxRate: Num = 0) {
  const lineTotals = lines.map((l) => round2(D(l.quantity).times(D(l.unitPrice))));
  const subtotal = sum(lineTotals);
  const disc = round2(discount);
  const net = subtotal.minus(disc);
  const taxAmount = round2(net.times(D(taxRate)).div(100));
  return { lineTotals, subtotal, discount: disc, net, taxAmount, total: net.plus(taxAmount) };
}

/** Weighted-average cost after receiving `qty` at `unitCost`. */
export function averageCost(oldQty: Num, oldCost: Num, qty: Num, unitCost: Num) {
  const total = D(oldQty).plus(D(qty));
  if (total.lte(0)) return D(unitCost).toDecimalPlaces(4);
  return D(oldQty).times(D(oldCost)).plus(D(qty).times(D(unitCost))).div(total).toDecimalPlaces(4);
}

export function pctChange(current: Num, previous: Num): number | null {
  const p = D(previous);
  if (p.isZero()) return null;
  return D(current).minus(p).div(p.abs()).times(100).toDecimalPlaces(1).toNumber();
}
