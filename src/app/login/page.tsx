import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/auth-forms";
import { AuthShell } from "@/components/auth-shell";
import { safePath } from "@/lib/safe-path";
import { googleConfigured } from "@/server/env";
import { getUser } from "@/server/session";
export const metadata: Metadata = { title: "Sign in" };
export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string; reset?: string; error?: string }> }) {
  const sp = await searchParams, next = safePath(sp.next);
  if (await getUser()) redirect(next);
  return <AuthShell title="Sign in" footer={<>New here? <Link className="font-medium text-primary hover:underline" href={`/signup${sp.next ? `?next=${encodeURIComponent(next)}` : ""}`}>Create an account</Link></>}>
    {sp.reset && <p role="status" className="mb-4 rounded-md bg-success-soft px-3 py-2 text-sm text-accent-foreground">Your password is changed. Sign in with the new one.</p>}
    {sp.error && <p role="alert" className="mb-4 rounded-md bg-danger-soft px-3 py-2 text-sm text-destructive">Google sign-in didn&apos;t finish. Please try again.</p>}
    <LoginForm next={next} google={googleConfigured()} /><p className="mt-4 text-center text-sm"><Link className="text-muted-foreground hover:underline" href="/forgot-password">Forgot your password?</Link></p></AuthShell>;
}
