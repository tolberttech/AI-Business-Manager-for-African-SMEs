import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/auth-shell";
import { AcceptButton } from "@/components/go-button";
import { Button } from "@/components/ui/button";
import { titleCase } from "@/lib/format";
import { findInvitation } from "@/server/services/workspace";
import { getUser } from "@/server/session";
export const metadata: Metadata = { title: "Invitation", referrer: "no-referrer", robots: { index: false } };
export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [inv, user] = await Promise.all([findInvitation(token), getUser()]);
  if (!inv) return <AuthShell title="This invitation isn't valid"><p className="text-sm">It may have expired, been cancelled or already been used. Ask the person who invited you for a new one.</p></AuthShell>;
  const next = `?next=${encodeURIComponent(`/invite/${token}`)}`;
  return <AuthShell title={`Join ${inv.business.name}`} description={`You're invited as ${titleCase(inv.role).toLowerCase()}, with the address ${inv.email}.`}>
    {!user ? <div className="space-y-2"><Button asChild className="w-full"><Link href={`/signup${next}`}>Create an account</Link></Button><Button asChild variant="outline" className="w-full"><Link href={`/login${next}`}>I already have an account</Link></Button></div>
      : user.email.toLowerCase() === inv.email ? <AcceptButton token={token} name={inv.business.name} />
      : <p className="text-sm">You&apos;re signed in as <strong className="break-all">{user.email}</strong>. Sign out, then open this link again with {inv.email}.</p>}
  </AuthShell>;
}
