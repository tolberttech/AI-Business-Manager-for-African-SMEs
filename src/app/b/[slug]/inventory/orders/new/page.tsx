import type { Metadata } from "next";
import Link from "next/link";
import { Empty, PageHeader, UpgradeWall } from "@/components/bits";
import { PurchaseForm } from "@/components/line-items";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { isoDate } from "@/lib/format";
import { can, hasFeature } from "@/lib/permissions";
import { requirePermission } from "@/server/context";
import { currencyOpts, productOpts, supplierOpts } from "@/server/options";
import { orNotFound } from "@/server/page";
import { pageCtx } from "@/server/session";

export const metadata: Metadata = { title: "New purchase order" };
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const d = await orNotFound(pageCtx(slug, async (c) => { requirePermission(c, "inventory.manage"); return { ok: hasFeature(c.plan, "purchasing"), bill: can(c.role, "billing.manage"), f: { products: await productOpts(c, true), suppliers: await supplierOpts(c), currencies: await currencyOpts(c), today: isoDate(c.today), currency: c.business.currency } }; }));
  if (!d.ok) return <UpgradeWall feature="purchasing" slug={slug} canBill={d.bill} />;
  const missing = !d.f.suppliers.length ? "supplier" : !d.f.products.length ? "product" : null;
  return <><PageHeader title="New purchase order" />{missing ? <Card><Empty title={`Add a ${missing} first`} action={<Button asChild><Link href={`/b/${slug}/${missing === "supplier" ? "suppliers" : "inventory"}`}>Add {missing}</Link></Button>}>An order needs a supplier and at least one product.</Empty></Card> : <PurchaseForm {...d.f} />}</>;
}
