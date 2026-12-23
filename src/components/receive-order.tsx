"use client";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";
import { useMutate } from "./workspace";

export function ReceiveOrder({ orderId, today, items }: { orderId: string; today: string; items: { id: string; name: string; left: string; unit: string }[] }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState<Record<string, string>>(() => Object.fromEntries(items.map((i) => [i.id, i.left])));
  const [date, setDate] = useState(today);
  const [dueDate, setDue] = useState("");
  const { pending, run } = useMutate();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button>Receive goods</Button></DialogTrigger>
      <DialogContent title="Receive goods" description="Enter what actually arrived. Stock goes up and a bill is created for these items.">
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); run("po.receive", { orderId, date, dueDate: dueDate || undefined, items: items.map((i) => ({ itemId: i.id, quantity: q[i.id] || 0 })) }, { onOk: () => setOpen(false) }); }}>
          {items.map((i) => <div key={i.id} className="flex items-center justify-between gap-3"><Label htmlFor={i.id} className="min-w-0"><span className="block truncate">{i.name}</span><span className="font-normal text-muted-foreground">{i.left} {i.unit} outstanding</span></Label><Input id={i.id} type="number" step="any" min="0" max={i.left} inputMode="decimal" className="w-28" value={q[i.id]} onChange={(e) => setQ((s) => ({ ...s, [i.id]: e.target.value }))} /></div>)}
          <div className="grid grid-cols-2 gap-3 border-t pt-4"><div className="space-y-1.5"><Label htmlFor="rd">Received on</Label><Input id="rd" type="date" required max={today} value={date} onChange={(e) => setDate(e.target.value)} /></div><div className="space-y-1.5"><Label htmlFor="du">Pay by (optional)</Label><Input id="du" type="date" value={dueDate} onChange={(e) => setDue(e.target.value)} /></div></div>
          <Button type="submit" className="w-full" disabled={pending}>{pending && <Loader2 className="animate-spin" />}Add to stock</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
