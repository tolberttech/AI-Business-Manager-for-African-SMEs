import type { Metadata } from "next";
import Link from "next/link";
import { NameForm, PasswordForm } from "@/components/auth-forms";
import { Wordmark } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { systemDb } from "@/server/db";
import { requireUser } from "@/server/session";
export const metadata: Metadata = { title: "Your account" };
export default async function Page() {
  const user = await requireUser();
  const hasPassword = !!(await systemDb.account.findFirst({ where: { userId: user.id, providerId: "credential" }, select: { id: true } }));
  return (
    <main className="mx-auto max-w-lg space-y-4 px-4 py-8"><div className="mb-6 flex items-center justify-between"><Link href="/businesses"><Wordmark /></Link><Button asChild variant="outline"><Link href="/businesses">Back to business</Link></Button></div>
      <h1 className="text-2xl font-semibold">Your account</h1><p className="text-sm break-all text-muted-foreground">{user.email}</p>
      <Card><CardHeader><CardTitle>Name</CardTitle></CardHeader><CardContent><NameForm name={user.name} /></CardContent></Card>
      <Card><CardHeader><CardTitle>Password</CardTitle></CardHeader><CardContent>{hasPassword ? <PasswordForm /> : <p className="text-sm text-muted-foreground">You sign in with Google, so there&apos;s no password here. To add one, use <Link className="text-primary underline" href="/forgot-password">reset password</Link>.</p>}</CardContent></Card></main>
  );
}
