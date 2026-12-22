import * as React from "react";
import { cn } from "@/lib/utils";
export const Table = ({ className, ...p }: React.ComponentProps<"table">) => (
  <div className="w-full overflow-x-auto"><table className={cn("w-full text-sm", className)} {...p} /></div>
);
export const THead = (p: React.ComponentProps<"thead">) => <thead {...p} />;
export const TBody = ({ className, ...p }: React.ComponentProps<"tbody">) => <tbody className={cn("[&_tr:last-child]:border-0", className)} {...p} />;
export const TR = ({ className, ...p }: React.ComponentProps<"tr">) => <tr className={cn("border-b transition-colors hover:bg-muted/50", className)} {...p} />;
type Cell = { num?: boolean };
export const TH = ({ className, num, ...p }: React.ComponentProps<"th"> & Cell) => <th scope="col" className={cn("h-10 px-4 text-left text-xs font-medium whitespace-nowrap text-muted-foreground", num && "text-right", className)} {...p} />;
export const TD = ({ className, num, ...p }: React.ComponentProps<"td"> & Cell) => <td className={cn("px-4 py-3 align-middle", num && "text-right whitespace-nowrap tabular-nums", className)} {...p} />;
