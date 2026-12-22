import Link from "next/link";
import { Card } from "@/components/ui/card";
import { Wordmark } from "./logo";
export const AuthShell = ({ title, description, children, footer }: { title: string; description?: React.ReactNode; children: React.ReactNode; footer?: React.ReactNode }) => (
  <main className="flex min-h-dvh flex-col items-center justify-center px-4 py-10">
    <Link href="/" className="mb-6"><Wordmark /></Link>
    <Card className="w-full max-w-md p-6 sm:p-8"><h1 className="text-xl font-semibold">{title}</h1>{description && <p className="mt-1.5 text-sm text-muted-foreground">{description}</p>}<div className="mt-6">{children}</div></Card>
    {footer && <p className="mt-5 text-sm text-muted-foreground">{footer}</p>}
  </main>
);
