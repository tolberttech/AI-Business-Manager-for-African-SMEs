import type { Metadata } from "next";
import { Plus } from "lucide-react";
import { PageHeader } from "@/components/bits";
import { ActionButton, FormDialog } from "@/components/form-dialog";
import { RoleSelect } from "@/components/role-select";
import { SettingsTabs } from "@/components/section-tabs";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { fmtDate, titleCase } from "@/lib/format";
import { PLANS } from "@/lib/permissions";
import { requirePermission } from "@/server/context";
import { orNotFound } from "@/server/page";
import { pageCtx } from "@/server/session";

export const metadata: Metadata = { title: "Team access" };
const ROLES = [["OWNER", "Everything, including plan, settings and other owners."], ["MANAGER", "Runs daily work: sales, money, stock and employees. Can invite accountants and staff."], ["ACCOUNTANT", "Money, reports, sales and payroll. Can view stock and employees."], ["STAFF", "Records sales and customers, sees stock and their own tasks. Can't see profit or account balances."]] as const;
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const d = await orNotFound(pageCtx(slug, async (c) => {
    requirePermission(c, "members.manage");
    return { members: await c.db.membership.findMany({ include: { user: { select: { name: true, email: true } } }, orderBy: { createdAt: "asc" } }), invites: await c.db.invitation.findMany({ where: { acceptedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" } }), me: c.userId, role: c.role, limit: PLANS[c.plan].limits.members, plan: PLANS[c.plan].name };
  }));
  const grant = d.role === "OWNER" ? ["STAFF", "ACCOUNTANT", "MANAGER", "OWNER"] : ["STAFF", "ACCOUNTANT"];
  return (
    <>
      <PageHeader title="Settings"><FormDialog title="Invite someone" description="They get a link that works for seven days and only with this email address." trigger={<><Plus />Invite</>} action="member.invite" submit="Create invitation" fields={[{ name: "email", label: "Email", type: "email", required: true }, { name: "role", label: "Role", type: "select", required: true, options: grant.map((r) => ({ value: r, label: titleCase(r) })) }]} /></PageHeader>
      <SettingsTabs slug={slug} active="team" />
      <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
        <Card className="h-fit min-w-0"><CardHeader><CardTitle>People with access</CardTitle><p className="text-sm text-muted-foreground">{d.members.length + d.invites.length} of {d.limit} on the {d.plan} plan</p></CardHeader><div className="pt-2"><Table><THead><TR><TH>Person</TH><TH>Role</TH><TH /></TR></THead><TBody>
          {d.members.map((m) => { const can = grant.includes(m.role) && m.userId !== d.me; return <TR key={m.id}><TD><span className="font-medium">{m.user.name}</span>{m.userId === d.me && <span className="text-muted-foreground"> (you)</span>}<span className="block text-xs break-all text-muted-foreground">{m.user.email}</span></TD><TD>{can ? <RoleSelect id={m.id} role={m.role} options={grant} name={m.user.name} /> : titleCase(m.role)}</TD><TD num>{can && <ActionButton action="member.remove" input={{ id: m.id }} trigger="Remove" variant="ghost" confirm={`${m.user.name} will lose access immediately.`} confirmLabel="Remove" />}</TD></TR>; })}
          {d.invites.map((i) => <TR key={i.id}><TD><span className="break-all">{i.email}</span><span className="block text-xs text-muted-foreground">Expires {fmtDate(i.expiresAt)}</span></TD><TD>{titleCase(i.role)} <Badge variant="warning">Invited</Badge></TD><TD num><ActionButton action="invitation.revoke" input={{ id: i.id }} trigger="Cancel" variant="ghost" /></TD></TR>)}
        </TBody></Table></div></Card>
        <Card className="h-fit"><CardHeader><CardTitle>What each role can do</CardTitle></CardHeader><CardContent><dl className="space-y-3 text-sm">{ROLES.map(([r, t]) => <div key={r}><dt className="font-medium">{titleCase(r)}</dt><dd className="text-muted-foreground">{t}</dd></div>)}</dl></CardContent></Card>
      </div>
    </>
  );
}
