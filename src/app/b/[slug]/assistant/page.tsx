import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { Chat } from "@/components/ai/chat";
import { History } from "@/components/ai/history";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { aiUsage, getConversation, listConversations } from "@/server/ai/assistant";
import { aiConfigured } from "@/server/ai";
import { orNotFound } from "@/server/page";
import { pageCtx } from "@/server/session";

export const metadata: Metadata = { title: "Assistant" };
export default async function Page({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ c?: string }> }) {
  const { slug } = await params, { c: id } = await searchParams;
  const d = await orNotFound(pageCtx(slug, async (c) => ({ list: await listConversations(c), messages: id ? await getConversation(c, id) : [], usage: await aiUsage(c) })));
  const items = d.list.map((x) => ({ id: x.id, title: x.title }));
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_16rem]">
      <Card className="flex h-[calc(100dvh-10.5rem)] min-h-96 min-w-0 flex-col overflow-hidden">
        {!aiConfigured() && <p className="border-b bg-warning-soft px-4 py-3 text-sm text-warning">The assistant isn&apos;t set up on this server yet. An administrator needs to add an AI provider key.</p>}
        <Chat key={id ?? "new"} initialId={id} initial={d.messages} />
      </Card>
      <aside className="space-y-3">
        <Button asChild variant="outline" className="w-full"><Link href={`/b/${slug}/assistant`}><Plus />New conversation</Link></Button>
        <p className="px-1 text-xs text-muted-foreground">{d.usage.used.toLocaleString("en")} of {d.usage.limit.toLocaleString("en")} messages used this month</p>
        {items.length > 0 && <><h2 className="px-1 text-sm font-semibold">Your conversations</h2><History items={items} active={id} /></>}
      </aside>
    </div>
  );
}
