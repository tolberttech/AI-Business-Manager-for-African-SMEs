import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SignupForm } from "@/components/auth-forms";
import { AuthShell } from "@/components/auth-shell";
import { TRIAL_DAYS } from "@/lib/permissions";
import { safePath } from "@/lib/safe-path";
import { googleConfigured, signupBlocked } from "@/server/env";
import { getUser } from "@/server/session";
export const metadata: Metadata = { title: "Create account" };
export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const sp = await searchParams, next = safePath(sp.next);
  if (await getUser()) redirect(next);
  return <AuthShell title="Create your account" description={`Free to start, with a ${TRIAL_DAYS}-day trial of the Professional plan. No card needed.`} footer={<>Already have an account? <Link className="font-medium text-primary hover:underline" href={`/login${sp.next ? `?next=${encodeURIComponent(next)}` : ""}`}>Sign in</Link></>}>
    {signupBlocked() && <p role="alert" className="mb-4 rounded-md bg-warning-soft px-3 py-2 text-sm text-warning">Email isn&apos;t set up on this server, so new accounts can&apos;t be confirmed yet. The administrator needs to add a mail server.</p>}
    <SignupForm next={next} google={googleConfigured()} /></AuthShell>;
}
