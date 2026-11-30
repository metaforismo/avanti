// Font swap layout shift: fonts held 2.5 s after the page has painted (late webfont), laptop
// and phone viewports without throttling, so the only thing moving the layout is the swap.
// Also: LCP with and without prefers-reduced-motion (the hero entrance delays LCP).
import { readFileSync } from "node:fs";
import { BASE, OBSERVERS, launch, newContext, apiLogin } from "./lib.mjs";

const token = readFileSync(new URL("./token.txt", import.meta.url), "utf8").trim();
const browser = await launch();
const routes = [
  "/",
  "/sicurezza",
  "/s/demo-milano-centro",
  `/pratica/${token}`,
  "/console/accedi",
  "/console",
];
for (const profile of ["laptop", "phone"]) {
  for (const path of routes) {
    const ctx = await newContext(browser, profile);
    if (path === "/console") await apiLogin(ctx);
    const page = await ctx.newPage();
    await page.addInitScript(OBSERVERS);
    await page.route(/\.woff2$/, async (route) => {
      await new Promise((r) => setTimeout(r, 2500));
      await route.continue();
    });
    await page.goto(BASE + path, { waitUntil: "load" });
    await page.waitForTimeout(4500);
    const perf = await page.evaluate(() => window.__perf);
    const late = perf.cls.filter((e) => e.t > 2000);
    const cls = late.reduce((s, e) => s + e.v, 0);
    console.log(
      `${profile} ${path.slice(0, 22).padEnd(22)} CLS after font swap ${cls.toFixed(4)} (total ${perf.cls.reduce((s, e) => s + e.v, 0).toFixed(4)})`,
    );
    for (const e of late.slice(0, 3))
      console.log(
        "   ",
        Math.round(e.t),
        e.v.toFixed(4),
        JSON.stringify(e.src.slice(0, 2)).slice(0, 400),
      );
    await ctx.close();
  }
}
// Reduced motion vs not: LCP on the landing and the office page, laptop, no throttling, 3 runs.
for (const path of ["/", "/s/demo-milano-centro"]) {
  for (const reduced of [false, true]) {
    const lcps = [];
    for (let i = 0; i < 3; i++) {
      const ctx = await newContext(browser, "laptop", {
        reducedMotion: reduced ? "reduce" : "no-preference",
      });
      const page = await ctx.newPage();
      await page.addInitScript(OBSERVERS);
      await page.goto(BASE + path, { waitUntil: "load" });
      await page.waitForTimeout(2500);
      const p = await page.evaluate(() => window.__perf);
      lcps.push([
        Math.round(p.fcp),
        Math.round(p.lcp.at(-1)?.t ?? 0),
        p.lcp.at(-1)?.el?.slice(0, 40),
      ]);
      await ctx.close();
    }
    console.log(`LCP ${path} reduced=${reduced}`, JSON.stringify(lcps));
  }
}
await browser.close();
