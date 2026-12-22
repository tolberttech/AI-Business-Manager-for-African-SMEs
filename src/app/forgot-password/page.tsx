import type { Metadata } from "next";
import Link from "next/link";
import { ForgotForm } from "@/components/auth-forms";
import { AuthShell } from "@/components/auth-shell";
import { emailConfigured, isProd } from "@/server/env";
export const metadata: Metadata = { title: "Reset password" };
export const dynamic = "force-dynamic";
export default function Page() {
  return <AuthShell title="Reset your password" description="We'll email you a link to choose a new one." footer={<Link className="font-medium text-primary hover:underline" href="/login">Back to sign in</Link>}>{isProd && !emailConfigured() ? <p role="alert" className="text-sm">Email isn&apos;t set up on this server, so reset links can&apos;t be sent. Contact the administrator.</p> : <ForgotForm />}</AuthShell>;
}
