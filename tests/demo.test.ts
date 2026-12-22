import { expect, it } from "vitest";
import { createDemoWorkspace } from "@/server/services/demo";
import { systemDb } from "@/server/db";
import { withTenant } from "@/server/context";
import * as fin from "@/server/services/finance";
import { cashFlow, dashboard } from "@/server/services/reports";
import { makeUser } from "./helpers";

it("builds a labelled demo whose books agree with each other", async () => {
  const user = await makeUser();
  const slug = await createDemoWorkspace(user);
  const b = await systemDb.business.findUniqueOrThrow({ where: { slug } });
  expect(b.isDemo).toBe(true); expect(b.name).toMatch(/^Demo/);
  await expect(createDemoWorkspace(user)).rejects.toThrow(/already have/);
  await withTenant({ businessId: b.id, userId: user.id, name: "x", role: "OWNER", source: "WEB" }, async (c) => {
    const d = await dashboard(c);
    if (!d.full) throw new Error();
    expect(d.trend.filter((m) => m.revenue > 0).length).toBeGreaterThanOrEqual(3);
    // Stock on hand must equal the sum of its movements, and the ledger must equal the balances.
    for (const p of await c.db.product.findMany({ include: { movements: true } })) expect(p.movements.reduce((a, m) => a + Number(m.quantity), 0)).toBeCloseTo(Number(p.quantity), 3);
    const cf = await cashFlow(c, { from: new Date("2000-01-01"), to: c.today });
    const ledger = await c.db.transaction.aggregate({ _sum: { baseAmount: true } });
    expect(cf.closing.toString()).toBe(ledger._sum.baseAmount!.toString());
    expect((await fin.listAccounts(c)).every((a) => a.balance.gte(0))).toBe(true);
    console.info({ rev: d.trend, cash: d.cash.toString(), low: d.inventory?.lowStock.length });
  });
});
