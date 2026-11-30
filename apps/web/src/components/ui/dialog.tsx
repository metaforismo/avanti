"use client";

import { X } from "lucide-react";
import { Dialog as Primitive } from "radix-ui";
import { useLayoutEffect, type ReactNode, type RefObject } from "react";
import { cn } from "@/lib/cn";
import { useReturnFocus } from "./return-focus";

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  className,
  returnFocusTo,
  closeLabel = "Chiudi",
  dismissible = true,
  focusContent = false,
  destructive = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
  /**
   * Where focus goes on close when the control that opened the dialog is gone, e.g. an item of a
   * closed menu. Otherwise focus goes back to that control.
   */
  returnFocusTo?: RefObject<HTMLElement | null>;
  /** The citizen app passes its own language; the console is Italian. */
  closeLabel?: string;
  /** False for content shown once (a temporary password): only its own button closes it. */
  dismissible?: boolean;
  /**
   * Focus the sheet itself on open, not its first control: for content to read (a list of
   * shortcuts), where a ring on the close button looks like a selection.
   */
  focusContent?: boolean;
  /**
   * A confirmation that destroys or ends something keeps the full veil. In the console every
   * other dialog dims the page lightly: the queue behind stays legible, it is not a new page.
   */
  destructive?: boolean;
}) {
  const focus = useReturnFocus(returnFocusTo);
  // Before the content mounts (Radix portals mount a render later): a field with autoFocus
  // inside takes focus first, and Radix then skips the opening event altogether.
  const { remember } = focus;
  useLayoutEffect(() => {
    if (open) remember();
  }, [open, remember]);
  return (
    <Primitive.Root open={open} onOpenChange={onOpenChange}>
      <Primitive.Portal>
        <Primitive.Overlay
          className={cn(
            "fixed inset-0 z-50 animate-fade-in bg-scrim data-[state=closed]:animate-fade-out",
            !destructive && "[:root.console_&]:bg-scrim/60",
          )}
        />
        <Primitive.Content
          onOpenAutoFocus={(event) => {
            focus.onOpenAutoFocus(event);
            if (!focusContent) return;
            event.preventDefault();
            (event.currentTarget as HTMLElement).focus();
          }}
          onEscapeKeyDown={(event) => !dismissible && event.preventDefault()}
          onInteractOutside={(event) => !dismissible && event.preventDefault()}
          onCloseAutoFocus={focus.onCloseAutoFocus}
          className={cn(
            // On a phone a sheet that slides from the bottom edge; from sm up a centred card.
            "fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] animate-sheet-in overflow-y-auto overscroll-contain rounded-t-xl bg-surface p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-float outline-none data-[state=closed]:animate-sheet-out",
            "sm:inset-auto sm:top-1/2 sm:left-1/2 sm:w-full sm:max-w-lg sm:-translate-x-1/2 sm:-translate-y-1/2 sm:animate-pop sm:rounded-xl sm:ring-1 sm:ring-line sm:data-[state=closed]:animate-sink",
            // The console reads denser: a smaller title, as on its pages. Its dark theme needs
            // the 1px ring above, where a shadow on a dark scrim no longer draws the edge.
            "[:root.console_&]:sm:p-5",
            className,
          )}
        >
          {/* The grabber of a phone sheet: says "this came up from below" at a glance. */}
          <div
            aria-hidden
            className="mx-auto -mt-3 mb-4 h-1.5 w-10 rounded-full bg-line sm:hidden"
          />
          <div className="mb-5 flex items-start justify-between gap-4">
            <div>
              <Primitive.Title className="font-display text-2xl font-semibold tracking-[-0.015em] [:root.console_&]:text-xl">
                {title}
              </Primitive.Title>
              {description ? (
                <Primitive.Description className="mt-1 text-ink-2 [:root.console_&]:text-body-sm">
                  {description}
                </Primitive.Description>
              ) : (
                <Primitive.Description className="sr-only">{title}</Primitive.Description>
              )}
            </div>
            {/* 44px target, the same minimum as every other control on the citizen's phone;
                the negative margin keeps the icon where it was. */}
            {dismissible && (
              <Primitive.Close
                className="-m-2 shrink-0 rounded-sm p-3 text-ink-3 transition-[background-color,color,transform] duration-150 ease-(--ease-out) hover:bg-sunk hover:text-ink active:scale-[0.94]"
                aria-label={closeLabel}
              >
                <X className="size-5" aria-hidden />
              </Primitive.Close>
            )}
          </div>
          {children}
        </Primitive.Content>
      </Primitive.Portal>
    </Primitive.Root>
  );
}
