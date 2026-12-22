import type { Metadata } from "next";
import Link from "next/link";
import { Wordmark } from "@/components/logo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { requireAdmin } from "@/server/session";
export const metadata: Metadata = { title: "Platform admin", robots: { index: false } };
export default async function Layout({ children }: { children: React.ReactNode }) {
  await requireAdmin();
  return <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6"><header className="mb-6 flex flex-wrap items-center gap-3"><Link href="/admin"><Wordmark /></Link><Badge variant="warning">Platform admin</Badge><nav className="ml-auto flex flex-wrap gap-1">{[["/admin", "Overview"], ["/admin/businesses", "Businesses"], ["/admin/pricing", "Prices"], ["/admin/health", "Health"], ["/businesses", "Leave admin"]].map(([h, l]) => <Button key={h} asChild variant="ghost" size="sm"><Link href={h!}>{l}</Link></Button>)}</nav></header><main>{children}</main></div>;
}
