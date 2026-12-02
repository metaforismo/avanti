import { gzipSync } from "node:zlib";
import { expect, test, type Page } from "@playwright/test";
import { logIn, startCase } from "./helpers";

/*
 * Performance budget per route (docs/perf/audit-2026-12.md, «Budget proposto»). Only what stays
 * the same on a loaded machine: bytes and layout shifts, never times.
 *
 * | Route              | Initial JS, gzip (build) | Today (30 Nov) | CLS (after a warm-up visit) | Today  |
 * | ------------------ | -----------------------: | -------------: | --------------------------: | -----: |
 * | /                  |                   176 KB |       167.8 KB |                      ≤ 0.02 |      0 |
 * | /sicurezza         |                   164 KB |       156.1 KB |                      ≤ 0.02 |      0 |
 * | /s/<sportello>     |                   178 KB |       169.2 KB |                      ≤ 0.02 |      0 |
 * | /pratica/<token>   |                   210 KB |       202.4 KB |                      ≤ 0.02 |      0 |
 * | /console/accedi    |                   163 KB |       155.3 KB |                      ≤ 0.02 |      0 |
 * | /console (coda)    |                   221 KB |       210.2 KB |                      ≤ 0.02 |      0 |
 *
 * The budget is main's value on 30 November 2026 (0d8cba9, `next build` + `next start`) plus
 * 5 %; «Today» is this branch. Lower a line when a change makes the route lighter. The queue's
 * CLS was 0.12 until 2 December 2026 (an erasure-request notice arriving with the list pushed
 * everything under the title down by 136 px); the console now draws its first screen with the
 * data already in. Its JS went from 220.6 to 210.2 KB on 2 December (first-sign-in gates and
 * «Nuova pratica» in chunks of their own): budget lowered to that + 5 %.
 *
 * - Initial JS: the gzip size of every script the route's HTML asks for (`<script src>` and
 *   `<link rel=preload as=script>`, not `noModule`), as `next start` would send it. The dev
 *   server ships unminified code with HMR: there the test is skipped, and
 *   `node docs/perf/scripts/budget.mjs` runs it against the build (port 3412).
 * - CLS: the layout shifts of a phone load, summed by a PerformanceObserver until the page has
 *   been still for 2 s. The first visit warms the fonts: a late font swap depends on the
 *   machine's load, a layout that jumps does not. Runs on the dev server like every other e2e.
 */
type Budget = { name: string; js: number; cls: number; desktop?: boolean };

const BUDGET: Record<string, Budget> = {
  home: { name: "/", js: 176, cls: 0.02 },
  security: { name: "/sicurezza", js: 164, cls: 0.02 },
  office: { name: "/s/<sportello>", js: 178, cls: 0.02 },
  practice: { name: "/pratica/<token>", js: 210, cls: 0.02 },
  login: { name: "/console/accedi", js: 163, cls: 0.02 },
  queue: { name: "/console (coda)", js: 221, cls: 0.02, desktop: true },
};

const OPERATOR = { email: "operatore@demo.avanti.local", password: "DemoAvanti2027!" };

async function pathFor(page: Page, key: keyof typeof BUDGET): Promise<string> {
  switch (key) {
    case "home":
      return "/";
    case "security":
      return "/sicurezza";
    case "office":
      return "/s/demo-milano-centro";
    case "practice":
      return `/pratica/${await startCase(page)}`;
    case "login":
      return "/console/accedi";
    case "queue":
      await logIn(page, OPERATOR);
      return "/console";
  }
  throw new Error(`No path for ${String(key)}`);
}

/** Every script the HTML of `path` makes the browser fetch at load, gzip-sized. */
async function initialScripts(page: Page, path: string) {
  const html = await (await page.request.get(path)).text();
  const sources = new Set<string>();
  for (const tag of html.match(/<script\b[^>]*>/g) ?? []) {
    if (/\bnoModule\b|\bnomodule\b/.test(tag)) continue;
    const src = /\bsrc="([^"]+)"/.exec(tag)?.[1];
    if (src) sources.add(src);
  }
  for (const tag of html.match(/<link\b[^>]*>/g) ?? []) {
    if (!/\bas="script"/.test(tag) || !/\brel="(?:preload|modulepreload)"/.test(tag)) continue;
    const href = /\bhref="([^"]+)"/.exec(tag)?.[1];
    if (href) sources.add(href);
  }
  let bytes = 0;
  for (const src of sources) {
    const body = await (await page.request.get(src.replace(/&amp;/g, "&"))).body();
    bytes += gzipSync(body).length;
  }
  return {
    dev: /hmr-client|next-devtools/.test(html),
    kilobytes: bytes / 1024,
    count: sources.size,
  };
}

/** CLS of one load: shifts without recent input, summed until the page has been still for 2 s. */
async function layoutShift(page: Page, path: string) {
  await page.addInitScript(() => {
    const w = window as typeof window & { __cls: number; __lastShift: number };
    w.__cls = 0;
    w.__lastShift = performance.now();
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & {
        value: number;
        hadRecentInput: boolean;
      })[]) {
        if (entry.hadRecentInput) continue;
        w.__cls += entry.value;
        w.__lastShift = performance.now();
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
  await page.goto(path, { waitUntil: "load" });
  await page.waitForFunction(
    () => {
      const w = window as typeof window & { __lastShift: number };
      return (
        performance.now() - w.__lastShift > 2_000 && !document.querySelector("[aria-busy=true]")
      );
    },
    undefined,
    { timeout: 30_000, polling: 250 },
  );
  return page.evaluate(() => (window as typeof window & { __cls: number }).__cls);
}

for (const key of Object.keys(BUDGET) as (keyof typeof BUDGET)[]) {
  const budget = BUDGET[key]!;

  test.describe(budget.name, () => {
    test.use(budget.desktop ? { viewport: { width: 1440, height: 900 }, isMobile: false } : {});

    test(`CLS ≤ ${budget.cls}`, async ({ page }) => {
      const path = await pathFor(page, key);
      // The warm-up visit: fonts and code in the cache, as on a second look at the page.
      await page.goto(path, { waitUntil: "load" });
      const cls = await layoutShift(page, path);
      // Printed so the table above can be lowered when a route gets better.
      console.log(`perf ${budget.name} CLS ${cls.toFixed(4)}`);
      expect(cls, `${budget.name}: CLS ${cls.toFixed(4)}`).toBeLessThanOrEqual(budget.cls);
    });

    test(`initial JS ≤ ${budget.js} KB gzip`, async ({ page }) => {
      const path = await pathFor(page, key);
      const scripts = await initialScripts(page, path);
      test.skip(
        scripts.dev,
        "Dev server: unminified code with HMR. Measured on the build by docs/perf/scripts/budget.mjs.",
      );
      expect(scripts.count).toBeGreaterThan(0);
      console.log(`perf ${budget.name} JS ${scripts.kilobytes.toFixed(1)} KB (${scripts.count})`);
      expect(
        scripts.kilobytes,
        `${budget.name}: ${scripts.kilobytes.toFixed(1)} KB in ${scripts.count} scripts`,
      ).toBeLessThanOrEqual(budget.js);
    });
  });
}
