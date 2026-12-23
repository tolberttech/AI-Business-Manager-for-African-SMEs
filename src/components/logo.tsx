import { cn } from "@/lib/utils";
/** Three rising bars inside a rounded tile. */
export const Mark = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 32 32" className={cn("size-8", className)} aria-hidden><rect width="32" height="32" rx="8" fill="var(--primary)" /><g fill="var(--primary-foreground)"><rect x="8" y="17" width="4" height="7" rx="1.2" /><rect x="14" y="12" width="4" height="12" rx="1.2" /><rect x="20" y="7" width="4" height="17" rx="1.2" /></g></svg>
);
export const Wordmark = () => <span className="flex items-center gap-2.5"><Mark /><span className="text-sm leading-tight font-semibold">AI Business Manager<span className="block text-xs font-normal text-muted-foreground">Africa</span></span></span>;
