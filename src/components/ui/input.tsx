import * as React from "react";
import { cn } from "@/lib/utils";
/* 16px on phones stops iOS from zooming into the field. */
const base = "w-full rounded-md border border-input bg-card px-3 text-base outline-none transition-shadow placeholder:text-muted-foreground/70 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30 disabled:opacity-60 aria-invalid:border-destructive md:text-sm";
export const Input = ({ className, ...p }: React.ComponentProps<"input">) => <input className={cn(base, "h-10 file:mr-3 file:h-full file:border-0 file:bg-transparent file:text-sm file:font-medium", className)} {...p} />;
export const Textarea = ({ className, ...p }: React.ComponentProps<"textarea">) => <textarea className={cn(base, "min-h-20 py-2", className)} {...p} />;
/** Native select: the fastest and most familiar picker on low-end phones. */
export const Select = ({ className, ...p }: React.ComponentProps<"select">) => <select className={cn(base, "h-10 pr-8", className)} {...p} />;
export const Label = ({ className, ...p }: React.ComponentProps<"label">) => <label className={cn("block text-sm font-medium", className)} {...p} />;
