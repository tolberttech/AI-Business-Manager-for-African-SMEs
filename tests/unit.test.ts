import { describe, expect, it } from "vitest";
import type { Subscription } from "@/generated/prisma/client";
import { addMonths, monthEnd, parseDate, todayIn } from "@/lib/dates";
import { averageCost, computeTotals, pctChange } from "@/lib/money";
import { evaluate, unverifiedFigures } from "@/server/ai/grounding";
import { effectivePlan, upgradeCreditDays } from "@/server/billing/plan";
import { fromStripeAmount, toStripeAmount } from "@/server/billing/providers";
import { sniffType } from "@/server/storage";
import { can } from "@/lib/permissions";
import { zDate, zMoney } from "@/lib/validation";

describe("money", () => {
  it("totals lines, discount and tax with decimal rounding", () => {
    const t = computeTotals([{ quantity: 3, unitPrice: 19.99 }, { quantity: "0.1", unitPrice: "0.2" }], 5, 15);
    expect(t.subtotal.toString()).toBe("59.99");
    expect(t.taxAmount.toString()).toBe("8.25");
    expect(t.total.toString()).toBe("63.24");
  });
  it("has no floating point drift", () => expect(computeTotals(Array(10).fill({ quantity: 1, unitPrice: 0.1 })).total.toString()).toBe("1"));
  it("averages cost by weight", () => {
    expect(averageCost(10, 5, 10, 7).toString()).toBe("6");
    expect(averageCost(0, 99, 5, 7).toString()).toBe("7");
  });
  it("has no percentage change from zero", () => { expect(pctChange(5, 0)).toBeNull(); expect(pctChange(50, -100)).toBe(150); });
});

describe("dates", () => {
  it("clamps month ends", () => {
    expect(addMonths(parseDate("2026-01-31"), 1).toISOString()).toContain("2026-02-28");
    expect(monthEnd(parseDate("2028-02-10")).toISOString()).toContain("2028-02-29");
  });
  it("uses the business's own calendar day", () => {
    const t = new Date("2026-05-01T23:30:00Z");
    expect(todayIn("Africa/Lagos", t).toISOString()).toContain("2026-05-02");
    expect(todayIn("Africa/Monrovia", t).toISOString()).toContain("2026-05-01");
  });
  it("rejects impossible dates and amounts", () => {
    expect(zDate.safeParse("2026-02-30").success).toBe(false);
    for (const v of [0, -1, 1.234, "abc", Infinity]) expect(zMoney.safeParse(v).success).toBe(false);
    expect(zMoney.parse("1234.56")).toBe(1234.56);
  });
});

describe("plans", () => {
  const now = new Date("2026-06-15T00:00:00Z");
  const sub = (o: Partial<Subscription>) => ({ plan: "PROFESSIONAL", status: "ACTIVE", trialEndsAt: null, currentPeriodEnd: null, ...o }) as Subscription;
  it("falls back to Free when a trial or period lapses", () => {
    expect(effectivePlan(null, now)).toBe("FREE");
    expect(effectivePlan(sub({ status: "TRIALING", trialEndsAt: new Date("2026-06-16") }), now)).toBe("PROFESSIONAL");
    expect(effectivePlan(sub({ status: "TRIALING", trialEndsAt: new Date("2026-06-14") }), now)).toBe("FREE");
    expect(effectivePlan(sub({ currentPeriodEnd: new Date("2026-06-13") }), now)).toBe("PROFESSIONAL"); // grace
    expect(effectivePlan(sub({ currentPeriodEnd: new Date("2026-06-11") }), now)).toBe("FREE");
    expect(effectivePlan(sub({ status: "CANCELED", currentPeriodEnd: new Date("2026-06-14") }), now)).toBe("FREE");
  });
  it("converts unused time on upgrade", () => {
    expect(upgradeCreditDays(new Date("2026-06-30T00:00:00Z"), 10, 25, now)).toBe(6);
    expect(upgradeCreditDays(new Date("2026-06-01T00:00:00Z"), 10, 25, now)).toBe(0);
  });
  it("handles zero-decimal currencies", () => { expect(toStripeAmount("10", "USD")).toBe(1000); expect(toStripeAmount("6000", "XOF")).toBe(6000); expect(fromStripeAmount(1000, "USD").toString()).toBe("10"); });
  it("restricts roles", () => {
    expect(can("STAFF", "finance.view")).toBe(false); expect(can("STAFF", "records.delete")).toBe(false);
    expect(can("ACCOUNTANT", "members.manage")).toBe(false); expect(can("MANAGER", "billing.manage")).toBe(false); expect(can("OWNER", "billing.manage")).toBe(true);
  });
});

describe("AI grounding", () => {
  it("flags money that is not in the evidence", () => {
    const ev = ['{"total":"12345.67","n":900}'];
    expect(unverifiedFigures("Sales were GHS 12,345.67, about GHS 12,346 or GHS 12.3k.", ev, ["GHS"])).toEqual([]);
    expect(unverifiedFigures("Profit was GHS 5,000.00 and 12 items sold.", ev, ["GHS"])).toEqual(["GHS 5,000.00"]);
  });
  it("calculates exactly and rejects code", () => {
    expect(evaluate("(0.1 + 0.2) * 10").toString()).toBe("3");
    expect(evaluate("-2 * (3 - 5) / 4").toString()).toBe("1");
    for (const x of ["1/0", "process.exit()", "1 +", "(1", "1 2", ""]) expect(() => evaluate(x)).toThrow();
  });
});

it("identifies uploads by content, not by name", () => {
  expect(sniffType(Buffer.from("%PDF-1.7"))?.ext).toBe("pdf");
  expect(sniffType(Buffer.from("<svg onload=alert(1)>"))).toBeNull();
  expect(sniffType(Buffer.from("<html>"))).toBeNull();
});
