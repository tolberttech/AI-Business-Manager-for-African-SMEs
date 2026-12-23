"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { COUNTRIES, CURRENCIES } from "@/lib/countries";
import { newBusiness } from "@/server/actions";
export function OnboardingForm() {
  const router = useRouter(), [busy, start] = useTransition();
  const [country, setCountry] = useState(""), [currency, setCurrency] = useState("");
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); const d = new FormData(e.currentTarget); start(async () => { const r = await newBusiness({ name: d.get("name"), industry: String(d.get("industry") || "").trim() || undefined, country, currency }).catch(() => ({ ok: false as const, error: "We couldn't reach the server. Please try again." })); if (r.ok) router.push(r.go); else toast.error(r.error); }); }}>
      <div className="space-y-1.5"><Label htmlFor="name">Business name</Label><Input id="name" name="name" required maxLength={100} autoComplete="organization" /></div>
      <div className="space-y-1.5"><Label htmlFor="industry">Type of business <span className="font-normal text-muted-foreground">(optional)</span></Label><Input id="industry" name="industry" maxLength={80} placeholder="e.g. Pharmacy, tailoring, food" /></div>
      <div className="space-y-1.5"><Label htmlFor="country">Country</Label><Select id="country" required value={country} onChange={(e) => { setCountry(e.target.value); setCurrency(COUNTRIES.find((c) => c.code === e.target.value)?.currency ?? ""); }}><option value="">Choose a country</option>{COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</Select></div>
      <div className="space-y-1.5"><Label htmlFor="currency">Currency you keep your books in</Label><Select id="currency" required value={currency} onChange={(e) => setCurrency(e.target.value)} aria-describedby="cur-h"><option value="">Choose a currency</option>{CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}</Select><p id="cur-h" className="text-xs text-muted-foreground">You can still take payments in other currencies. This can&apos;t change once you have records.</p></div>
      <Button type="submit" className="w-full" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Create business</Button>
    </form>
  );
}
