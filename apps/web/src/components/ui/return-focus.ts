"use client";

import { useCallback, useRef, type RefObject } from "react";

/*
 * The element focused just before the current one. A field with `autoFocus` inside the dialog
 * takes focus while React mounts it, before Radix announces the opening: by then the opener is
 * no longer the active element, only the one focus came from.
 */
let previous: Element | null = null;
let tracking = false;
function track() {
  if (tracking || typeof document === "undefined") return;
  tracking = true;
  document.addEventListener("focusin", (event) => {
    previous = event.relatedTarget instanceof Element ? event.relatedTarget : null;
  });
}

/**
 * Gives the keyboard back to whoever opened a Radix dialog that has no `Dialog.Trigger` (opened
 * from state: a shortcut, a menu item, a button elsewhere). Radix returns focus to its trigger,
 * and without one it lands on <body>: a screen reader user starts again from the top (WCAG 2.4.3).
 *
 * Spread the handlers on `Dialog.Content`. On close the opener wins if it is still on the page;
 * otherwise `fallback` (e.g. the button of a menu that has closed meanwhile).
 */
export function useReturnFocus(fallback?: RefObject<HTMLElement | null>) {
  track();
  const opener = useRef<HTMLElement | null>(null);
  const keep = (active: Element | null) => {
    opener.current = active instanceof HTMLElement && active !== document.body ? active : null;
  };
  // Stable: a dialog calls it from an effect when it opens.
  const remember = useCallback(() => {
    const active = document.activeElement;
    opener.current = active instanceof HTMLElement && active !== document.body ? active : null;
  }, []);
  return {
    /** Call when asking the dialog to open (before its content mounts): who has focus now. */
    remember,
    onOpenAutoFocus: (event: Event) => {
      if (opener.current) return;
      const content = event.currentTarget;
      const active = document.activeElement;
      keep(content instanceof Node && active && content.contains(active) ? previous : active);
    },
    onCloseAutoFocus: (event: Event) => {
      const target = [opener.current, fallback?.current].find(
        (node): node is HTMLElement => node instanceof HTMLElement && node.isConnected,
      );
      opener.current = null;
      if (!target) return;
      event.preventDefault();
      target.focus();
    },
  };
}
