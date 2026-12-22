import Link from "next/link";
import { AuthShell } from "@/components/auth-shell";
import { Button } from "@/components/ui/button";
export default function NotFound() { return <AuthShell title="Page not found" description="The link may be old, or the page may have moved."><Button asChild className="w-full"><Link href="/">Go to the home page</Link></Button></AuthShell>; }
