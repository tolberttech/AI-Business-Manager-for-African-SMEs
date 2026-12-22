"use client";
import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
export function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return <Button variant="outline" onClick={async () => { try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 2000); } catch { toast.error("Your browser blocked copying. Select the text and copy it."); } }}>{done ? <Check /> : <Copy />}{done ? "Copied" : "Copy text"}</Button>;
}
