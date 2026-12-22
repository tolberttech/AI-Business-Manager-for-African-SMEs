import Link from "next/link";
import { Button } from "@/components/ui/button";
export default function NotFound() {
  return <div className="py-20 text-center"><h1 className="text-xl font-semibold">We couldn&apos;t find that</h1><p className="mt-1 text-sm text-muted-foreground">It may have been removed, or you may not have access to it.</p><Button asChild className="mt-5"><Link href="/businesses">Go to your business</Link></Button></div>;
}
