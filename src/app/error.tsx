"use client";
import { Button } from "@/components/ui/button";
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) { return <main className="grid min-h-dvh place-items-center p-6 text-center"><div><h1 className="text-xl font-semibold">Something went wrong</h1><p className="mt-1 text-sm text-muted-foreground">The problem has been reported. Please try again.</p><Button className="mt-5" onClick={reset}>Try again</Button></div></main>; }
