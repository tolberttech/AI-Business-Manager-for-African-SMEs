import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/bits";
import { SalesForm } from "@/components/line-items";
import { isoDate } from "@/lib/format";
import { orNotFound } from "@/server/page";
import { requirePermission } from "@/server/context";
import { accountOpts, currencyOpts, customerOpts, productOpts } from "@/server/options";
import { getInvoice } from "@/server/services/sales";
import { pageCtx } from "@/server/session";

export const metadata: Metadata = { title: "Edit" };
export default async function Page({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const p = await orNotFound(pageCtx(slug, async (c) => {
    requirePermission(c, "sales.manage");
    const i = await getInvoice(c, id);
    return {
      number: i.number, type: i.type, editable: i.status === "DRAFT" || (i.type === "QUOTATION" && i.status === "SENT"),
      form: { products: await productOpts(c), customers: await customerOpts(c), accounts: await accountOpts(c), currencies: await currencyOpts(c), today: isoDate(c.today), taxRate: "0", taxName: c.business.taxName, currency: c.business.currency },
      initial: { id, customerId: i.customerId ?? "", issueDate: isoDate(i.issueDate), dueDate: i.dueDate ? isoDate(i.dueDate) : "", currency: i.currency, discount: i.discount.toString(), taxRate: i.taxRate.toString(), notes: i.notes ?? "", items: i.items.map((x) => ({ productId: x.productId ?? "", description: x.description, quantity: x.quantity.toString(), price: x.unitPrice.toString() })) },
    };
  }));
  if (!p.editable) redirect(`/b/${slug}/sales/${id}`);
  return <><PageHeader title={`Edit ${p.number}`} /><SalesForm type={p.type} {...p.form} initial={p.initial} /></>;
}
