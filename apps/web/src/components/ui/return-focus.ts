"use client";

import { useRef, type RefObject } from "react";

/**
 * Gives the keyboard back to whoever opened a Radix dialog that has no `Dialog.Trigger` (opened
 * from state: a shortcut, a menu item, a button elsewhere). Radix returns focus to its trigger,
 * and without one it lands on <body>: a screen reader user starts again from the top (WCAG 2.4.3).
 *
 * Spread the handlers on `Dialog.Content`. `onOpenAutoFocus` runs before Radix moves focus in, so
 * the active element is still the opener. On close the opener wins if it is still on the page;
 * otherwise `fallback` (e.g. the button of a menu that has closed meanwhile).
 */
export function useReturnFocus(fallback?: RefObject<HTMLElement | null>) {
  const opener = useRef<HTMLElement | null>(null);
  return {
    onOpenAutoFocus: () => {
      const active = document.activeElement;
      opener.current = active instanceof HTMLElement && active !== document.body ? active : null;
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
