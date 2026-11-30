"use client";

import { useSyncExternalStore } from "react";
import type { CitizenMessages, Widen } from "@/lib/citizen/messages-core";

const noSubscribe = () => () => {};

/**
 * In the server's HTML only: if the scripts never arrive (a waiting-room Wi-Fi that drops them)
 * the page looks ready but nothing answers. After 12 s, by CSS alone, this says so and offers a
 * reload; without JavaScript at all it shows at once. Hydration removes it.
 */
export function StalledNotice({
  m,
  lang,
  dir,
}: {
  m: Widen<CitizenMessages>;
  lang?: string;
  dir?: "ltr" | "rtl";
}) {
  const hydrated = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
  if (hydrated) return null;
  return (
    <>
      <noscript
        dangerouslySetInnerHTML={{ __html: "<style>.cz-stalled{animation-delay:0s}</style>" }}
      />
      <p
        lang={lang}
        dir={dir}
        role="status"
        className="cz-stalled fixed inset-x-0 bottom-0 z-50 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-contrast px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-center text-on-contrast"
      >
        <span>{m.common.stalledTitle}</span>
        {/* An empty href is this same page: the link works without any script. */}
        <a href="" className="inline-flex min-h-11 items-center font-semibold underline">
          {m.common.stalledReload}
        </a>
      </p>
    </>
  );
}

/**
 * The server's page is readable at once but inert until React runs (citizen-app.tsx): on a slow
 * network a tap did nothing and said nothing. A thin line runs along the top edge meanwhile (from
 * 400 ms on, so a fast load never shows it) and a screen reader hears that the page is loading;
 * both go the moment the page answers. No full-screen spinner: the text is already there to read.
 */
export function ArrivingLine({ label }: { label: string }) {
  const hydrated = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
  if (hydrated) return null;
  return (
    <div
      role="status"
      data-arriving
      className="cz-arriving pointer-events-none fixed inset-x-0 top-0 z-50 h-[3px] overflow-hidden bg-stamp-wash"
    >
      <span aria-hidden className="block h-full w-2/5 bg-stamp" />
      <span className="sr-only">{label}</span>
    </div>
  );
}
