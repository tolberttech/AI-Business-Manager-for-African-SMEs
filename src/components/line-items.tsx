"use client";
import { useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { money } from "@/lib/format";
import { useMutate } from "./workspace";

export interface ProductOption { id: string; name: string; price: number; stock: number | null; unit: string }
interface Row { key: number; productId: string; description: string; quantity: string; price: string }
type Opt = { value: string; label: string };
const cents = (n: number) => Math.round((n + Number.EPSILON) * 100);
const num = (s: string) => Number(s) || 0;

interface Common { products: ProductOption[]; today: string; currencies: Opt[]; currency: string }
export interface SalesInitial { id: string; customerId: string; issueDate: string; dueDate: string; currency: string; discount: string; taxRate: string; notes: string; items: { productId: string; description: string; quantity: string; price: string }[] }

function useRows(products: ProductOption[], initial?: SalesInitial["items"]) {
  const [rows, setRows] = useState<Row[]>(() => (initial ?? [{ productId: "", description: "", quantity: "1", price: "" }]).map((r, key) => ({ ...r, key })));
  const [next, setNext] = useState(1000);
  return {
    rows,
    add: () => { setRows((r) => [...r, { key: next, productId: "", description: "", quantity: "1", price: "" }]); setNext(next + 1); },
    remove: (key: number) => setRows((r) => r.filter((x) => x.key !== key)),
    set: (key: number, patch: Partial<Row>) => setRows((r) => r.map((x) => (x.key === key ? { ...x, ...patch } : x))),
    pick: (key: number, id: string, withPrice: boolean) => { const p = products.find((x) => x.id === id); setRows((r) => r.map((x) => (x.key === key ? { ...x, productId: id, ...(p ? { description: p.name, ...(withPrice ? { price: String(p.price) } : {}) } : {}) } : x))); },
    subtotal: rows.reduce((a, r) => a + cents(num(r.quantity) * num(r.price)), 0) / 100,
  };
}

function Rows({ t, products, errors, currency, purchase }: { t: ReturnType<typeof useRows>; products: ProductOption[]; errors: Record<string, string>; currency: string; purchase?: boolean }) {
  return (
    <Card className="p-4 sm:p-5">
      <h2 className="mb-3 font-semibold">Items</h2>
      <div className="space-y-4">
        {t.rows.map((r, i) => {
          const p = products.find((x) => x.id === r.productId);
          const bad = Object.entries(errors).find(([k]) => k.startsWith(`items.${i}.`))?.[1];
          return (
            <fieldset key={r.key} className="grid grid-cols-6 gap-2 border-b pb-4 sm:grid-cols-12 sm:border-0 sm:pb-0">
              <legend className="sr-only">Item {i + 1}</legend>
              {products.length > 0 && <div className="col-span-6 sm:col-span-3"><Label className="mb-1 block text-xs text-muted-foreground" htmlFor={`p${r.key}`}>Product</Label><Select id={`p${r.key}`} required={purchase} value={r.productId} onChange={(e) => t.pick(r.key, e.target.value, !purchase)}><option value="">{purchase ? "Choose a product" : "Other item"}</option>{products.map((x) => <option key={x.id} value={x.id}>{x.name}{x.stock !== null ? ` (${x.stock} left)` : ""}</option>)}</Select></div>}
              {!purchase && <div className={`col-span-6 ${products.length ? "sm:col-span-3" : "sm:col-span-6"}`}><Label className="mb-1 block text-xs text-muted-foreground" htmlFor={`d${r.key}`}>Description</Label><Input id={`d${r.key}`} required value={r.description} maxLength={300} onChange={(e) => t.set(r.key, { description: e.target.value })} /></div>}
              <div className="col-span-2 sm:col-span-2"><Label className="mb-1 block text-xs text-muted-foreground" htmlFor={`q${r.key}`}>Quantity</Label><Input id={`q${r.key}`} type="number" inputMode="decimal" step="any" min="0.001" required value={r.quantity} onChange={(e) => t.set(r.key, { quantity: e.target.value })} /></div>
              <div className={`col-span-3 ${purchase ? "sm:col-span-3" : "sm:col-span-2"}`}><Label className="mb-1 block text-xs text-muted-foreground" htmlFor={`u${r.key}`}>{purchase ? "Cost each" : "Price each"}</Label><Input id={`u${r.key}`} type="number" inputMode="decimal" step="0.01" min="0" required value={r.price} onChange={(e) => t.set(r.key, { price: e.target.value })} /></div>
              <div className="col-span-1 flex items-end justify-end sm:order-last"><Button type="button" variant="ghost" size="icon" aria-label={`Remove item ${i + 1}`} disabled={t.rows.length === 1} onClick={() => t.remove(r.key)}><Trash2 /></Button></div>
              <p className={`col-span-6 text-right text-sm tabular-nums sm:flex sm:items-end sm:justify-end sm:pb-2.5 ${purchase ? "sm:col-span-3" : "sm:col-span-1"}`}>{money(cents(num(r.quantity) * num(r.price)) / 100, currency).replace(`${currency} `, "")}</p>
              {bad && <p className="col-span-full text-xs text-destructive">{bad}</p>}
              {!purchase && p?.stock != null && num(r.quantity) > p.stock && <p className="col-span-full text-xs text-warning">Only {p.stock} {p.unit} in stock.</p>}
            </fieldset>
          );
        })}
      </div>
      <Button type="button" variant="outline" size="sm" className="mt-4" onClick={t.add}><Plus />Add item</Button>
    </Card>
  );
}

export function SalesForm({ type, products, customers, accounts, today, taxRate, taxName, currencies, currency, initial, customerId = "" }: Common & { type: "INVOICE" | "QUOTATION" | "SALE"; customers: Opt[]; accounts: (Opt & { type: string })[]; taxRate: string; taxName: string; initial?: SalesInitial; customerId?: string }) {
  const { pending, run } = useMutate();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const t = useRows(products, initial?.items);
  const [f, setF] = useState({ customerId: initial?.customerId ?? customerId, issueDate: initial?.issueDate ?? today, dueDate: initial?.dueDate ?? "", currency: initial?.currency ?? currency, discount: initial?.discount ?? "", taxRate: initial?.taxRate ?? taxRate, notes: initial?.notes ?? "", accountId: accounts[0]?.value ?? "", method: accounts[0]?.type === "MOBILE_MONEY" ? "MOBILE_MONEY" : accounts[0]?.type === "BANK" ? "BANK_TRANSFER" : "CASH", reference: "" });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const net = t.subtotal - num(f.discount), tax = cents((net * num(f.taxRate)) / 100) / 100;

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const draft = ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value === "draft";
    setErrors({});
    run(initial ? "invoice.update" : "invoice.create", {
      ...(initial ? { id: initial.id } : {}), type, draft, customerId: f.customerId || undefined, issueDate: f.issueDate, dueDate: f.dueDate || undefined, currency: f.currency, discount: f.discount || 0, taxRate: f.taxRate || 0, notes: f.notes.trim() || undefined,
      items: t.rows.map((r) => ({ productId: r.productId || undefined, description: r.description, quantity: r.quantity, unitPrice: r.price })),
      ...(type === "SALE" ? { payment: { accountId: f.accountId, method: f.method, reference: f.reference.trim() || undefined } } : {}),
    }, { onFields: setErrors });
  }
  const field = (name: string, label: string, el: React.ReactNode) => <div className="space-y-1.5"><Label htmlFor={`f-${name}`}>{label}</Label>{el}{errors[name] && <p className="text-xs text-destructive">{errors[name]}</p>}</div>;
  return (
    <form onSubmit={submit} className="grid gap-4 lg:grid-cols-[1fr_20rem]">
      <div className="space-y-4">
        <Card className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5">
          {field("customerId", type === "INVOICE" ? "Customer" : "Customer (optional)", <Select id="f-customerId" required={type === "INVOICE"} value={f.customerId} onChange={set("customerId")}><option value="">{type === "INVOICE" ? "Choose a customer" : "Walk-in customer"}</option>{customers.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</Select>)}
          {currencies.length > 1 && field("currency", "Currency", <Select id="f-currency" value={f.currency} onChange={set("currency")}>{currencies.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</Select>)}
          {field("issueDate", "Date", <Input id="f-issueDate" type="date" required value={f.issueDate} max={type === "QUOTATION" ? undefined : today} onChange={set("issueDate")} />)}
          {type !== "SALE" && field("dueDate", type === "QUOTATION" ? "Valid until (optional)" : "Due date (optional)", <Input id="f-dueDate" type="date" min={f.issueDate} value={f.dueDate} onChange={set("dueDate")} />)}
        </Card>
        <Rows t={t} products={products} errors={errors} currency={f.currency} />
        <Card className="p-4 sm:p-5">{field("notes", "Notes for the customer (optional)", <Textarea id="f-notes" value={f.notes} maxLength={1000} onChange={set("notes")} />)}</Card>
      </div>
      <Card className="h-fit space-y-4 p-4 sm:p-5 lg:sticky lg:top-20">
        <div className="grid grid-cols-2 gap-3">
          {field("discount", "Discount", <Input id="f-discount" type="number" inputMode="decimal" min="0" step="0.01" placeholder="0.00" value={f.discount} onChange={set("discount")} />)}
          {field("taxRate", `${taxName} %`, <Input id="f-taxRate" type="number" inputMode="decimal" min="0" max="100" step="0.001" value={f.taxRate} onChange={set("taxRate")} />)}
        </div>
        <dl className="space-y-1.5 text-sm tabular-nums">
          <div className="flex justify-between"><dt className="text-muted-foreground">Subtotal</dt><dd>{money(t.subtotal, f.currency)}</dd></div>
          {num(f.discount) > 0 && <div className="flex justify-between"><dt className="text-muted-foreground">Discount</dt><dd>-{money(num(f.discount), f.currency)}</dd></div>}
          <div className="flex justify-between"><dt className="text-muted-foreground">{taxName}</dt><dd>{money(tax, f.currency)}</dd></div>
          <div className="flex justify-between border-t pt-2 text-base font-semibold"><dt>Total</dt><dd>{money(net + tax, f.currency)}</dd></div>
        </dl>
        {type === "SALE" && <>
          {field("accountId", "Paid into", <Select id="f-accountId" required value={f.accountId} onChange={set("accountId")}>{accounts.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}</Select>)}
          {field("method", "Payment method", <Select id="f-method" value={f.method} onChange={set("method")}><option value="CASH">Cash</option><option value="MOBILE_MONEY">Mobile money</option><option value="BANK_TRANSFER">Bank transfer</option><option value="OTHER">Other</option></Select>)}
          {f.method !== "CASH" && field("reference", "Payment reference (optional)", <Input id="f-reference" value={f.reference} maxLength={100} onChange={set("reference")} />)}
        </>}
        <div className="space-y-2">
          <Button type="submit" value="issue" className="w-full" disabled={pending}>{pending && <Loader2 className="animate-spin" />}{type === "SALE" ? "Record sale" : initial && type === "QUOTATION" ? "Save quotation" : type === "QUOTATION" ? "Create quotation" : "Issue invoice"}</Button>
          {type === "INVOICE" && <Button type="submit" value="draft" variant="outline" className="w-full" disabled={pending}>Save as draft</Button>}
        </div>
        {type === "INVOICE" && <p className="text-xs text-muted-foreground">Issuing takes the items out of stock. An issued invoice can be voided but not edited.</p>}
      </Card>
    </form>
  );
}

export function PurchaseForm({ products, suppliers, today, currencies, currency }: Common & { suppliers: Opt[] }) {
  const { pending, run } = useMutate();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const t = useRows(products);
  const [f, setF] = useState({ supplierId: "", orderDate: today, expectedDate: "", currency, notes: "" });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <form className="max-w-3xl space-y-4" onSubmit={(e) => { e.preventDefault(); setErrors({}); run("po.create", { supplierId: f.supplierId, orderDate: f.orderDate, expectedDate: f.expectedDate || undefined, currency: f.currency, notes: f.notes.trim() || undefined, items: t.rows.map((r) => ({ productId: r.productId, quantity: r.quantity, unitCost: r.price })) }, { onFields: setErrors }); }}>
      <Card className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5">
        <div className="space-y-1.5"><Label htmlFor="s">Supplier</Label><Select id="s" required value={f.supplierId} onChange={set("supplierId")}><option value="">Choose a supplier</option>{suppliers.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</Select></div>
        {currencies.length > 1 && <div className="space-y-1.5"><Label htmlFor="c">Currency</Label><Select id="c" value={f.currency} onChange={set("currency")}>{currencies.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</Select></div>}
        <div className="space-y-1.5"><Label htmlFor="o">Order date</Label><Input id="o" type="date" required value={f.orderDate} max={today} onChange={set("orderDate")} /></div>
        <div className="space-y-1.5"><Label htmlFor="x">Expected (optional)</Label><Input id="x" type="date" min={f.orderDate} value={f.expectedDate} onChange={set("expectedDate")} /></div>
      </Card>
      <Rows t={t} products={products} errors={errors} currency={f.currency} purchase />
      <Card className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
        <p className="font-semibold tabular-nums">Total {money(t.subtotal, f.currency)}</p>
        <Button type="submit" disabled={pending}>{pending && <Loader2 className="animate-spin" />}Create order</Button>
      </Card>
    </form>
  );
}
