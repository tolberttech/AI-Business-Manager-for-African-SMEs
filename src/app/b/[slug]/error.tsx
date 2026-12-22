"use client";
import { Button } from "@/components/ui/button";
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return <div className="py-20 text-center"><h1 className="text-xl font-semibold">This page couldn&apos;t be loaded</h1><p className="mt-1 text-sm text-muted-foreground">Your records are safe. The problem has been reported.</p><Button className="mt-5" onClick={reset}>Try again</Button></div>;
}
