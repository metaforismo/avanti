// What-if experiments on the phone profile, by rewriting the HTML in flight (no app change):
// A) baseline; B) CSS inlined in the HTML (Next experimental.inlineCss); C) no preload of the
// editorial display face; D) B + C. 5 runs each, medians of first paint, FCP, LCP.
import { BASE, OBSERVERS, launch, newContext, throttle } from "./lib.mjs";

const browser = await launch();
const cssCache = new Map();
async function css(href) {
  if (!cssCache.has(href)) cssCache.set(href, await (await fetch(BASE + href)).text());
  return cssCache.get(href);
}
async function rewrite(html, { inline, noDisplayPreload }) {
  if (noDisplayPreload)
    html = html.replace(
      /<link rel="preload" href="\/_next\/static\/media\/74effe3e2193102a[^>]*>/,
      "",
    );
  if (inline) {
    const links = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"[^>]*>/g)];
    for (const [tag, href] of links)
      html = html.replace(
        tag,
        `<style>${(await css(href)).replace(/url\(\.\.\/media/g, "url(/_next/static/media")}</style>`,
      );
  }
  return html;
}
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const VARIANTS = {
  A: {},
  B: { inline: true },
  C: { noDisplayPreload: true },
  D: { inline: true, noDisplayPreload: true },
};
for (const path of ["/", "/s/demo-milano-centro"]) {
  for (const [name, opts] of Object.entries(VARIANTS)) {
    if (path !== "/" && opts.noDisplayPreload) continue;
    const runs = [];
    for (let i = 0; i < 5; i++) {
      const ctx = await newContext(browser, "phone");
      const page = await ctx.newPage();
      await page.addInitScript(OBSERVERS);
      await page.route(BASE + path, async (route) => {
        const res = await route.fetch();
        route.fulfill({ response: res, body: await rewrite(await res.text(), opts) });
      });
      await throttle(page, "phone");
      await page.goto(BASE + path, { waitUntil: "load", timeout: 120000 });
      await page.waitForTimeout(3000);
      const p = await page.evaluate(() => ({
        ...window.__perf,
        fp: performance.getEntriesByName("first-paint")[0]?.startTime,
        cls: window.__perf.cls.reduce((s, e) => s + e.v, 0),
      }));
      runs.push({
        fp: Math.round(p.fp),
        fcp: Math.round(p.fcp),
        lcp: Math.round(p.lcp.at(-1)?.t ?? 0),
        cls: p.cls,
      });
      await ctx.close();
    }
    console.log(
      path.padEnd(22),
      name,
      JSON.stringify(opts).padEnd(42),
      "FP",
      median(runs.map((r) => r.fp)),
      "FCP",
      median(runs.map((r) => r.fcp)),
      "LCP",
      median(runs.map((r) => r.lcp)),
      "CLSmax",
      Math.max(...runs.map((r) => r.cls)).toFixed(3),
    );
  }
}
await browser.close();
