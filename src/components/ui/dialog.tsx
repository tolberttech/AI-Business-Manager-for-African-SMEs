"use client";
import * as React from "react";
import { X } from "lucide-react";
import { Dialog as D } from "radix-ui";
import { cn } from "@/lib/utils";

export const Dialog = D.Root;
export const DialogTrigger = D.Trigger;
export const DialogClose = D.Close;
const overlay = "fixed inset-0 z-50 bg-black/45 backdrop-blur-[1px]";
const close = (
  <D.Close className="absolute top-3.5 right-3.5 grid size-9 place-items-center rounded-md text-muted-foreground hover:bg-muted" aria-label="Close"><X className="size-4" /></D.Close>
);
export function DialogContent({ className, children, title, description, ...p }: React.ComponentProps<typeof D.Content> & { title: string; description?: string }) {
  return (
    <D.Portal>
      <D.Overlay className={overlay} />
      <D.Content {...(description ? {} : { "aria-describedby": undefined })} className={cn("fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] overflow-y-auto rounded-t-2xl border bg-popover p-5 text-popover-foreground shadow-xl outline-none sm:inset-auto sm:top-1/2 sm:left-1/2 sm:w-[calc(100vw-2rem)] sm:max-w-lg sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:p-6", className)} {...p}>
        <D.Title className="pr-10 text-lg font-semibold">{title}</D.Title>
        {description && <D.Description className="mt-1 text-sm text-muted-foreground">{description}</D.Description>}
        <div className="mt-5">{children}</div>
        {close}
      </D.Content>
    </D.Portal>
  );
}
export function SheetContent({ className, children, title, side = "right", ...p }: React.ComponentProps<typeof D.Content> & { title: string; side?: "left" | "right" }) {
  return (
    <D.Portal>
      <D.Overlay className={overlay} />
      <D.Content aria-describedby={undefined} className={cn("fixed inset-y-0 z-50 flex w-full flex-col bg-popover text-popover-foreground shadow-xl outline-none", side === "right" ? "right-0 border-l sm:max-w-md" : "left-0 max-w-[17rem] border-r", className)} {...p}>
        <D.Title className="sr-only">{title}</D.Title>
        {children}
        {close}
      </D.Content>
    </D.Portal>
  );
}
