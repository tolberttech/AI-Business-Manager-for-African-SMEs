import type { Metadata } from "next";
import { PageHeader } from "@/components/bits";
import { SalesForm } from "@/components/line-items";
import { isoDate } from "@/lib/format";
import { requirePermission } from "@/server/context";
import { accountOpts, currencyOpts, customerOpts, productOpts } from "@/server/options";
import { pageCtx } from "@/server/session";

export const metadata: Metadata = { title: "New sale" };
const T = { SALE: ["Record a sale", "For customers who pay in full now."], INVOICE: ["New invoice", "For customers who pay later."], QUOTATION: ["New quotation", "A price offer. It doesn't affect stock or accounts."] } as const;

export default async function Page({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ type?: string; customer?: string }> }) {
  const { slug } = await params, sp = await searchParams;
  const type = sp.type && sp.type in T ? (sp.type as keyof typeof T) : "INVOICE";
  const p = await pageCtx(slug, async (c) => {
    requirePermission(c, "sales.manage");
    return { products: await productOpts(c), customers: await customerOpts(c), accounts: await accountOpts(c), currencies: await currencyOpts(c), today: isoDate(c.today), taxRate: c.business.taxRate.toString(), taxName: c.business.taxName, currency: c.business.currency };
  });
  return <><PageHeader title={T[type][0]} description={T[type][1]} /><SalesForm key={type} type={type} {...p} customerId={p.customers.some((c) => c.value === sp.customer) ? sp.customer : ""} /></>;
}
