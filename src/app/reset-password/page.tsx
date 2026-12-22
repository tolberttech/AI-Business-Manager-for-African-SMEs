import type { Metadata } from "next";
import Link from "next/link";
import { ResetForm } from "@/components/auth-forms";
import { AuthShell } from "@/components/auth-shell";
export const metadata: Metadata = { title: "Choose a new password", referrer: "no-referrer" };
export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string; error?: string }> }) {
  const { token, error } = await searchParams;
  return <AuthShell title="Choose a new password">{token && !error ? <ResetForm token={token} /> : <p className="text-sm">This link has expired or was already used. <Link className="text-primary underline" href="/forgot-password">Ask for a new one</Link>.</p>}</AuthShell>;
}
