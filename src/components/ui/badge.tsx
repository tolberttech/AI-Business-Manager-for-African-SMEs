import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
const v = cva("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap", {
  variants: { variant: { neutral: "bg-muted text-muted-foreground", success: "bg-success-soft text-accent-foreground", warning: "bg-warning-soft text-warning", danger: "bg-danger-soft text-destructive", outline: "border text-muted-foreground" } },
  defaultVariants: { variant: "neutral" },
});
export type BadgeVariant = NonNullable<VariantProps<typeof v>["variant"]>;
export const Badge = ({ className, variant, ...p }: React.ComponentProps<"span"> & VariantProps<typeof v>) => <span className={cn(v({ variant }), className)} {...p} />;
