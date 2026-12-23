import * as React from "react";
import { cn } from "@/lib/utils";
type P = React.ComponentProps<"div">;
export const Card = ({ className, ...p }: P) => <div className={cn("rounded-xl border bg-card text-card-foreground", className)} {...p} />;
export const CardHeader = ({ className, ...p }: P) => <div className={cn("flex flex-wrap items-start justify-between gap-2 px-5 pt-5", className)} {...p} />;
export const CardTitle = ({ className, ...p }: React.ComponentProps<"h2">) => <h2 className={cn("font-semibold leading-tight", className)} {...p} />;
export const CardDescription = ({ className, ...p }: P) => <div className={cn("text-sm text-muted-foreground", className)} {...p} />;
export const CardContent = ({ className, ...p }: P) => <div className={cn("p-5", className)} {...p} />;
