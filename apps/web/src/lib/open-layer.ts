/**
 * True while a dialog or menu is open and owns the keyboard. One that is already closing stays
 * in the page until its exit animation ends: a shortcut pressed right after Esc must not be lost.
 */
export function layerOpen(): boolean {
  return ["dialog", "alertdialog", "menu"].some((role) =>
    document.querySelector(`[role="${role}"]:not([data-state="closed"])`),
  );
}
