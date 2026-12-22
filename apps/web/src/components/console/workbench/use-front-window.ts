"use client";

import { useCallback, useEffect, useState } from "react";

type PictureInPicture = {
  requestWindow(options: { width: number; height: number }): Promise<Window>;
};
const api = () =>
  (window as Window & { documentPictureInPicture?: PictureInPicture }).documentPictureInPicture;

const WIDTH = 460;

/**
 * A small window that stays in front of the CAF's software, for the desks where that software
 * needs the whole screen: Chrome and Edge keep a document picture-in-picture window above every
 * other. The caller draws into it with a portal, so nothing is loaded twice and the marks are the
 * same. Where the browser has none, the same page opens in a narrow window to put beside it.
 */
export function useFrontWindow() {
  const [front, setFront] = useState<Window | null>(null);

  const open = useCallback(async () => {
    const pip = api();
    const height = Math.min(760, window.screen.availHeight);
    if (!pip) {
      const left = Math.max(0, window.screen.availWidth - WIDTH);
      window.open(
        window.location.pathname,
        "avanti-compila",
        `popup,width=${WIDTH},height=${window.screen.availHeight},left=${left},top=0`,
      );
      return;
    }
    let target: Window;
    try {
      target = await pip.requestWindow({ width: WIDTH, height });
    } catch {
      // Refused by the browser: the page keeps working where it is.
      return;
    }
    const { document: page } = target;
    page.documentElement.lang = "it";
    page.documentElement.className = document.documentElement.className;
    page.body.className = document.body.className;
    page.title = document.title;
    for (const sheet of document.querySelectorAll('link[rel="stylesheet"], style'))
      page.head.append(page.importNode(sheet, true));
    target.addEventListener("pagehide", () => setFront(null), { once: true });
    setFront(target);
  }, []);

  useEffect(() => () => front?.close(), [front]);

  return { front, open, close: useCallback(() => front?.close(), [front]) };
}
