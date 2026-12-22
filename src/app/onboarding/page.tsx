import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/auth-shell";
import { DemoButton } from "@/components/go-button";
import { OnboardingForm } from "@/components/onboarding-form";
import { listMyBusinesses, requireUser } from "@/server/session";
export const metadata: Metadata = { title: "Set up your business" };
export default async function Page() {
  const user = await requireUser(), mine = await listMyBusinesses(user.id);
  return <AuthShell title={mine.length ? "Add a business" : `Welcome, ${user.name.split(" ")[0]}`} description="Each business has its own private records, team and plan." footer={mine.length ? <Link className="font-medium text-primary hover:underline" href="/businesses">Back to your business</Link> : undefined}><OnboardingForm />{!mine.some((m) => m.business.isDemo) && <div className="mt-6 border-t pt-6"><p className="mb-3 text-sm text-muted-foreground">Want to look around first? A demo workspace is filled with made-up sample data and kept apart from your real business.</p><DemoButton /></div>}</AuthShell>;
}
