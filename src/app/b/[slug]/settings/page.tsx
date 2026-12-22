import type { Metadata } from "next";
import { Definition, PageHeader, UpgradeWall } from "@/components/bits";
import { ActionForm } from "@/components/form-dialog";
import { LogoUpload } from "@/components/logo-upload";
import { SettingsTabs } from "@/components/section-tabs";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { countryName, COUNTRIES, CURRENCIES } from "@/lib/countries";
import { can, hasFeature } from "@/lib/permissions";
import { requirePermission } from "@/server/context";
import { orNotFound } from "@/server/page";
import { pageCtx } from "@/server/session";

export const metadata: Metadata = { title: "Settings" };
const ZONES = [...new Set(["UTC", ...COUNTRIES.map((c) => c.timezone)])].sort();
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { b, role, plan } = await orNotFound(pageCtx(slug, async (c) => { requirePermission(c, "members.manage"); return { b: c.business, role: c.role, plan: c.plan }; }));
  const edit = can(role, "settings.manage");
  return (
    <>
      <PageHeader title="Settings" />
      <SettingsTabs slug={slug} active="" />
      <div className="max-w-3xl space-y-4">
        <Card><CardHeader><div><CardTitle>Business profile</CardTitle><CardDescription className="mt-1">These details appear on your invoices and receipts.</CardDescription></div></CardHeader><CardContent className="space-y-6">
          {edit ? <><LogoUpload url={b.logoFileId ? `/b/${slug}/files/${b.logoFileId}` : null} />
            <ActionForm key={b.updatedAt.toISOString()} action="settings.update" submit="Save changes" fields={[
              { name: "name", label: "Business name", required: true, defaultValue: b.name }, { name: "industry", label: "Type of business", half: true, defaultValue: b.industry }, { name: "taxId", label: "Tax or registration number", half: true, defaultValue: b.taxId },
              { name: "phone", label: "Phone", type: "tel", half: true, defaultValue: b.phone }, { name: "email", label: "Email", type: "email", half: true, defaultValue: b.email }, { name: "address", label: "Address", type: "textarea", defaultValue: b.address },
              { name: "taxName", label: "Tax name", half: true, required: true, defaultValue: b.taxName, hint: "Shown on invoices, e.g. VAT or GST" }, { name: "taxRate", label: "Tax rate %", type: "number", half: true, defaultValue: b.taxRate.toString(), hint: "Default for new invoices" },
              { name: "currency", label: "Main currency", type: "select", required: true, half: true, options: CURRENCIES.map((c) => ({ value: c, label: c })), defaultValue: b.currency, hint: "Can't change once you have records" }, { name: "timezone", label: "Time zone", type: "select", required: true, half: true, options: (ZONES.includes(b.timezone) ? ZONES : [b.timezone, ...ZONES]).map((z) => ({ value: z, label: z.replace(/_/g, " ") })), defaultValue: b.timezone },
              { name: "invoiceNotes", label: "Text at the bottom of invoices", type: "textarea", defaultValue: b.invoiceNotes, placeholder: "How to pay you: bank or mobile money details" },
            ]} /></> : <Definition items={[["Name", b.name], ["Country", countryName(b.country)], ["Currency", b.currency], ["Phone", b.phone], ["Address", b.address]]} />}
        </CardContent></Card>
        {edit && (hasFeature(plan, "automation") ? <Card><CardHeader><div><CardTitle>Automation</CardTitle>{b.isDemo && <CardDescription className="mt-1">Nothing is sent from a demo workspace.</CardDescription>}</div></CardHeader><CardContent><ActionForm key={`${b.autoPaymentReminders}${b.weeklySummary}`} action="automation.update" submit="Save" fields={[{ name: "autoPaymentReminders", label: "Email payment reminders to customers", type: "checkbox", defaultValue: b.autoPaymentReminders, hint: "For overdue invoices, at most once a week each." }, { name: "weeklySummary", label: "Email owners a summary every Monday", type: "checkbox", defaultValue: b.weeklySummary }]} /></CardContent></Card> : <UpgradeWall feature="automation" slug={slug} canBill={can(role, "billing.manage")} />)}
      </div>
    </>
  );
}
