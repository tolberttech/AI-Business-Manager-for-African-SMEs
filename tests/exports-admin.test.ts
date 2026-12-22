import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { addDays } from "@/lib/dates";
import { safePath } from "@/lib/safe-path";
import { effectivePlan } from "@/server/billing/plan";
import { priceFor } from "@/server/billing/service";
import { systemDb } from "@/server/db";
import * as admin from "@/server/services/admin";
import { buildReport, REPORTS, reportToPdf, reportToXlsx, resolveRange, type ReportKind } from "@/server/services/exports";
import { recordTransaction, TransactionInput } from "@/server/services/finance";
import { day, iso, makeBusiness } from "./helpers";

const range = () => ({ from: day(-20), to: day() });
const sub = (id: string) => systemDb.subscription.findUniqueOrThrow({ where: { businessId: id } });

describe("report files", () => {
  it("every report opens as PDF and Excel, and figures stay exact numbers", async () => {
    const t = await makeBusiness();
    const income = await t.cat("Other income").catch(() => t.as((c) => c.db.category.findFirstOrThrow({ where: { type: "INCOME" } })));
    await t.as((c) => recordTransaction(c, TransactionInput.parse({ kind: "INCOME", accountId: t.cash.id, categoryId: income.id, amount: "1234.56", date: iso(), description: "=HYPERLINK(\"http://evil\")" })));
    for (const kind of Object.keys(REPORTS) as ReportKind[]) await t.as(async (c) => {
      const r = await buildReport(c, kind, range());
      expect(r.sections.length, kind).toBeGreaterThan(0);
      expect((await reportToPdf(c, r)).subarray(0, 5).toString()).toBe("%PDF-");
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load((await reportToXlsx(c, r)) as unknown as ArrayBuffer);
      const values: unknown[] = []; wb.eachSheet((s) => s.eachRow((row) => row.eachCell((cell) => { values.push(cell.value); expect(cell.type).not.toBe(ExcelJS.ValueType.Formula); })));
      if (kind === "profit" || kind === "transactions") expect(values).toContain(1234.56);
    });
  });
  it("needs a plan with exports, and the right role", async () => {
    const t = await makeBusiness("FREE");
    await t.as(async (c) => { const r = await buildReport(c, "profit", range()); await expect(reportToPdf(c, r)).rejects.toMatchObject({ status: 402 }); await expect(reportToXlsx(c, r)).rejects.toMatchObject({ status: 402 }); });
    await expect(t.as((c) => buildReport(c, "profit", range()), "STAFF")).rejects.toMatchObject({ status: 403 });
    await expect(t.as((c) => buildReport(c, "transactions", range()), "STAFF")).rejects.toMatchObject({ status: 403 });
  });
  it("ignores bad dates", () => {
    expect(resolveRange(day(), { period: "custom", from: "nonsense", to: "2026-99-99" }).to).toEqual(day());
    expect(resolveRange(day(), { from: iso(5), to: iso(-5) }).period).toBe("month");
  });
});

describe("platform admin", () => {
  const boss = { id: "admin", name: "Boss" };
  it("grants, extends, records a payment and ends plans, all logged", async () => {
    const t = await makeBusiness("FREE"), businessId = t.business.id, admn = { ...boss, id: t.user.id };
    await admin.extendTrial(admn, { businessId, days: 7, reason: "Slow start" });
    expect(effectivePlan(await sub(businessId))).toBe("PROFESSIONAL");
    await admin.grantPlan(admn, { businessId, plan: "STARTER", until: day(10), reason: "Partner" });
    expect(await sub(businessId)).toMatchObject({ plan: "STARTER", status: "ACTIVE" });
    await expect(admin.extendTrial(admn, { businessId, days: 7, reason: "x" })).rejects.toThrow(/paid plan/);
    await admin.recordManualPayment(admn, admin.ManualInput.parse({ businessId, plan: "PROFESSIONAL", amount: "300", currency: "GHS", note: "MoMo 1" }));
    const s = await sub(businessId);
    expect(s.plan).toBe("PROFESSIONAL"); expect(s.currentPeriodEnd!.getTime()).toBeGreaterThan(addDays(new Date(), 26).getTime());
    expect(await systemDb.billingPayment.findFirst({ where: { businessId } })).toMatchObject({ status: "PAID", provider: "manual" });
    await admin.endPlan(admn, { businessId, reason: "Asked" });
    expect(effectivePlan(await sub(businessId))).toBe("FREE");
    expect(await systemDb.auditLog.count({ where: { businessId, source: "ADMIN" } })).toBe(4);
  });
  it("leaves Stripe subscriptions and demo workspaces alone", async () => {
    const t = await makeBusiness("STARTER"), i = { businessId: t.business.id, plan: "BUSINESS" as const, until: day(9), reason: "x" };
    await systemDb.subscription.update({ where: { businessId: i.businessId }, data: { providerSubscriptionId: `sub_${i.businessId}` } });
    await expect(admin.grantPlan(boss, i)).rejects.toThrow(/Stripe/);
    await systemDb.business.update({ where: { id: i.businessId }, data: { isDemo: true } });
    await expect(admin.grantPlan(boss, i)).rejects.toMatchObject({ status: 404 });
  });
  it("sets prices by country and falls back", async () => {
    await admin.savePrice(admin.PriceInput.parse({ plan: "STARTER", country: "SN", currency: "XOF", amount: "4000" }));
    expect(await priceFor("STARTER", "SN")).toMatchObject({ currency: "XOF" });
    const row = (await admin.adminPrices()).find((p) => p.country === "SN")!;
    await admin.deletePrice(row.id);
    expect(await priceFor("STARTER", "SN")).toMatchObject({ currency: "USD" });
    expect(admin.PriceInput.safeParse({ plan: "STARTER", country: "ZZ", currency: "USD", amount: "1" }).success).toBe(false);
  });
});

it("sign-in only returns to paths on this site", () => {
  for (const bad of ["//evil.com", "/\\evil.com", "https://evil.com", "javascript:alert(1)", "/a\\b", "/\t/evil.com", undefined, ["/a"]]) expect(safePath(bad as string)).toBe("/businesses");
  expect(safePath("/invite/abc?x=1")).toBe("/invite/abc?x=1");
});
