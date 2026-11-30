import { BASE, OBSERVERS, launch, newContext, throttle } from "./lib.mjs";
const browser = await launch();
for (const path of ["/", "/s/demo-milano-centro"])
  for (const reduced of [false, true]) {
    const out = [];
    for (let i = 0; i < 3; i++) {
      const ctx = await newContext(browser, "phone", {
        reducedMotion: reduced ? "reduce" : "no-preference",
      });
      const page = await ctx.newPage();
      await page.addInitScript(OBSERVERS);
      await throttle(page, "phone");
      await page.goto(BASE + path, { waitUntil: "load", timeout: 120000 });
      await page.waitForTimeout(3000);
      const p = await page.evaluate(() => window.__perf);
      out.push([Math.round(p.fcp), Math.round(p.lcp.at(-1)?.t ?? 0)]);
      await ctx.close();
    }
    console.log(path, "reduced", reduced, "FCP/LCP", JSON.stringify(out));
  }
await browser.close();
