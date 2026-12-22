"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { Bell, Check, ChevronsUpDown, Loader2, LogOut, Menu, Moon, Plus, Search, Shield, Sparkles, Sun, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, SheetContent } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { authClient } from "@/lib/auth-client";
import type { RoleName } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { globalSearch, mutate } from "@/server/actions";
import type { Hit } from "@/server/services/workspace";
import { ChatPanel } from "../ai/chat";
import { WorkspaceProvider } from "../workspace";
import { navFor } from "./nav";

export interface ShellProps {
  workspace: { slug: string; name: string; currency: string; role: RoleName; isDemo: boolean; logo: string | null; planLabel: string };
  businesses: { slug: string; name: string }[];
  user: { name: string; email: string; admin: boolean };
  notifications: { id: string; title: string; body: string; link: string | null; read: boolean; when: string }[];
  banner: { text: string; href: string } | null;
  children: React.ReactNode;
}

const Avatar = ({ name, logo }: { name: string; logo?: string | null }) =>
  logo ? <img src={logo} alt="" className="size-8 shrink-0 rounded-md bg-white object-contain" /> // eslint-disable-line @next/next/no-img-element
    : <span className="grid size-8 shrink-0 place-items-center rounded-md bg-accent text-sm font-semibold text-accent-foreground">{name.replace(/^Demo:\s*/, "").charAt(0).toUpperCase()}</span>;

function SearchDialog({ slug, open, setOpen }: { slug: string; open: boolean; setOpen: (o: boolean) => void }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [state, setState] = useState<{ q: string; hits: Hit[]; error?: boolean }>({ q: "", hits: [] });
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;
    let live = true;
    const t = setTimeout(() => globalSearch(slug, term).then((hits) => live && setState({ q: term, hits }), () => live && setState({ q: term, hits: [], error: true })), 220);
    return () => { live = false; clearTimeout(t); };
  }, [q, slug]);
  const term = q.trim(), ready = state.q === term;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent title="Search" className="sm:top-24 sm:translate-y-0">
        <form onSubmit={(e) => { e.preventDefault(); if (ready && state.hits[0]) { setOpen(false); router.push(state.hits[0].href); } }}>
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} type="search" aria-label="Search this business" placeholder="Customers, invoices, products, transactions" className="h-11 w-full rounded-md border border-input bg-card px-3 text-base outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30" />
        </form>
        <div className="mt-3 min-h-32">
          {term.length < 2 ? <p className="p-3 text-sm text-muted-foreground">Type at least two letters.</p>
            : !ready ? <p className="flex items-center gap-2 p-3 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Searching…</p>
            : state.error ? <p className="p-3 text-sm text-destructive">Search failed. Please try again.</p>
            : !state.hits.length ? <p className="p-3 text-sm text-muted-foreground">Nothing found for “{term}”.</p>
            : <ul>{state.hits.map((h, i) => <li key={h.href + i}><Link href={h.href} onClick={() => setOpen(false)} className="flex items-center gap-3 rounded-md px-3 py-2.5 text-sm hover:bg-muted"><span className="min-w-0 flex-1"><span className="block truncate font-medium">{h.title}</span><span className="block truncate text-xs text-muted-foreground">{h.subtitle}</span></span><span className="text-xs text-muted-foreground">{h.type}</span></Link></li>)}</ul>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function Shell({ workspace: w, businesses, user, notifications, banner, children }: ShellProps) {
  const path = usePathname();
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const [menu, setMenu] = useState(false);
  const [ai, setAi] = useState(false);
  const [aiMounted, setAiMounted] = useState(false);
  const [search, setSearch] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const base = `/b/${w.slug}`;
  const items = navFor(w.role);
  const section = path.slice(base.length + 1).split("/")[0] ?? "";
  const unread = notifications.filter((n) => !n.read).length;
  const hasAi = items.some((i) => i.path === "assistant");
  const openAi = () => { setAiMounted(true); setAi(true); };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setSearch(true); }
      if (e.key === "Escape") setAi(false);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => { if (ai) panel.current?.querySelector("textarea")?.focus(); }, [ai]);

  const sidebar = (
    <div className="flex h-full flex-col">
      <DropdownMenu>
        <DropdownMenuTrigger className="m-3 flex items-center gap-2.5 rounded-lg border bg-card p-2 text-left outline-none hover:bg-muted focus-visible:ring-[3px]">
          <Avatar name={w.name} logo={w.logo} />
          <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{w.name}</span><span className="block text-xs text-muted-foreground">{w.planLabel}</span></span>
          <ChevronsUpDown className="size-4 text-muted-foreground" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-60">
          <DropdownMenuLabel>Your businesses</DropdownMenuLabel>
          {businesses.map((b) => <DropdownMenuItem key={b.slug} asChild><Link href={`/b/${b.slug}`} onClick={() => setMenu(false)}><span className="flex-1 truncate">{b.name}</span>{b.slug === w.slug && <Check />}</Link></DropdownMenuItem>)}
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild><Link href="/onboarding"><Plus />Add a business</Link></DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <nav aria-label="Main" className="flex-1 space-y-0.5 overflow-y-auto px-3 pb-4">
        {items.map(({ path: p, label, icon: Icon }) => (
          <Link key={p} href={p ? `${base}/${p}` : base} onClick={() => setMenu(false)} aria-current={section === p ? "page" : undefined}
            className={cn("flex h-10 items-center gap-3 rounded-md px-3 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground lg:h-9", section === p && "bg-accent font-medium text-accent-foreground hover:bg-accent hover:text-accent-foreground")}><Icon className="size-4" />{label}</Link>
        ))}
      </nav>
    </div>
  );

  return (
    <WorkspaceProvider value={{ slug: w.slug, currency: w.currency, name: w.name }}>
      <a href="#main" className="sr-only z-50 rounded bg-primary px-3 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2">Skip to content</a>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 border-r bg-card lg:block">{sidebar}</aside>
      <div className={cn("flex min-h-dvh flex-col transition-[padding] lg:pl-60", ai && "xl:pr-[26rem]")}>
        <header className="sticky top-0 z-20 flex h-14 items-center gap-1.5 border-b bg-background/90 px-3 backdrop-blur sm:px-5">
          <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open menu" onClick={() => setMenu(true)}><Menu /></Button>
          <Dialog open={menu} onOpenChange={setMenu}><SheetContent title="Menu" side="left" className="pt-10">{sidebar}</SheetContent></Dialog>
          <button onClick={() => setSearch(true)} className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-md border bg-card px-3 text-sm text-muted-foreground hover:bg-muted sm:max-w-xs"><Search className="size-4 shrink-0" /><span className="truncate">Search</span><kbd className="ml-auto hidden rounded border px-1.5 text-[0.6875rem] sm:block">Ctrl K</kbd></button>
          <div className="ml-auto flex items-center gap-0.5">
            {hasAi && <Button variant={ai ? "secondary" : "ghost"} size="sm" className="hidden sm:inline-flex" onClick={() => (ai ? setAi(false) : openAi())}><Sparkles />Ask AI</Button>}
            <DropdownMenu onOpenChange={(o) => { if (o && unread) void mutate(w.slug, "notifications.read", {}); }}>
              <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} className="relative"><Bell />{unread > 0 && <span className="absolute top-1 right-1 grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[0.625rem] font-semibold text-destructive-foreground">{unread > 9 ? "9+" : unread}</span>}</Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-[min(22rem,calc(100vw-1.5rem))]">
                <DropdownMenuLabel>Notifications</DropdownMenuLabel>
                {!notifications.length && <p className="px-2.5 pt-1 pb-3 text-sm text-muted-foreground">Nothing needs your attention.</p>}
                {notifications.map((n) => <DropdownMenuItem key={n.id} asChild><Link href={n.link ?? base} className="items-start!"><span className={cn("mt-1.5 size-2 shrink-0 rounded-full", !n.read && "bg-primary")} /><span className="min-w-0"><span className="block font-medium">{n.title}</span><span className="block text-xs text-muted-foreground">{n.body}</span><span className="block text-xs text-muted-foreground">{n.when}</span></span></Link></DropdownMenuItem>)}
              </DropdownMenuContent>
            </DropdownMenu>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label="Account"><User /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel><span className="block text-sm font-medium text-foreground">{user.name}</span>{user.email}</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={(e) => { e.preventDefault(); setTheme(resolvedTheme === "dark" ? "light" : "dark"); }}><Sun className="dark:hidden" /><Moon className="hidden dark:block" />Switch light or dark</DropdownMenuItem>
                {user.admin && <DropdownMenuItem asChild><Link href="/admin"><Shield />Platform admin</Link></DropdownMenuItem>}
                <DropdownMenuItem asChild><Link href="/account"><User />Your account</Link></DropdownMenuItem>
                <DropdownMenuItem onSelect={async () => { await authClient.signOut(); router.push("/login"); router.refresh(); }}><LogOut />Sign out</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
        {w.isDemo && <p className="border-b bg-warning-soft px-4 py-2 text-center text-sm text-warning">Demo workspace. Every name and figure here is sample data.</p>}
        {banner && <p className="border-b bg-accent px-4 py-2 text-center text-sm text-accent-foreground">{banner.text} <Link href={banner.href} className="font-medium underline">See plans</Link></p>}
        <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 pt-6 pb-28 sm:px-6 lg:pb-12">{children}</main>
      </div>
      {hasAi && (
        <>
          {!ai && section !== "assistant" && <button onClick={openAi} aria-label="Ask the assistant" className="fixed right-4 bottom-5 z-30 grid size-14 place-items-center rounded-full bg-primary text-primary-foreground shadow-lg sm:hidden"><Sparkles className="size-6" /></button>}
          <aside ref={panel} hidden={!ai} aria-label="Assistant" className="fixed inset-y-0 right-0 z-40 flex w-full flex-col border-l bg-popover shadow-xl [&[hidden]]:hidden sm:w-[26rem] xl:shadow-none">
            {aiMounted && <ChatPanel />}
            <Button variant="ghost" size="sm" className="absolute top-2.5 right-3" onClick={() => setAi(false)}>Close</Button>
          </aside>
        </>
      )}
      <SearchDialog slug={w.slug} open={search} setOpen={setSearch} />
    </WorkspaceProvider>
  );
}
