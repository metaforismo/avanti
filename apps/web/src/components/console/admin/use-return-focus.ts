import { useCallback, useMemo, useRef, type RefObject } from "react";

/**
 * Where focus goes when a dialog closes. Dialogs opened from state have no Radix trigger, so
 * without this focus falls to the top of the page: `remember()` notes the control that opened
 * it (call it in that control's click), and the ref answers with it while it is still on the
 * page, otherwise with `fallback` (the row's button may be gone after a deletion).
 */
export function useReturnFocus(fallback?: RefObject<HTMLElement | null>) {
  const opener = useRef<HTMLElement | null>(null);
  const target = useMemo<RefObject<HTMLElement | null>>(
    () => ({
      get current() {
        const element = opener.current;
        return element?.isConnected ? element : (fallback?.current ?? null);
      },
      set current(element) {
        opener.current = element;
      },
    }),
    [fallback],
  );
  const remember = useCallback(() => {
    const active = document.activeElement;
    opener.current = active instanceof HTMLElement && active !== document.body ? active : null;
  }, []);
  return [target, remember] as const;
}
