import { BASE, OBSERVERS, apiLogin, launch, newContext } from "./lib.mjs";
const browser = await launch();
const ctx = await newContext(browser, "laptop");
await apiLogin(ctx);
const page = await ctx.newPage();
await page.addInitScript(OBSERVERS);
await page.goto(`${BASE}/console`, { waitUntil: "networkidle" });
await page.waitForTimeout(1500);
const cdp = await ctx.newCDPSession(page);
await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
const counts = await page.evaluate(() => ({
  nodes: document.querySelectorAll("*").length,
  rows: document.querySelectorAll("a[href^='/console/pratiche/']").length,
}));
const events = [];
cdp.on("Tracing.dataCollected", (e) => events.push(...e.value));
const done = new Promise((r) => cdp.once("Tracing.tracingComplete", r));
await cdp.send("Tracing.start", {
  categories: "devtools.timeline,disabled-by-default-devtools.timeline",
  transferMode: "ReportEvents",
});
await page.keyboard.press("ControlOrMeta+k");
await page.waitForTimeout(1500);
await cdp.send("Tracing.end");
await done;
const main = events.filter((e) => e.ph === "X" && e.dur > 2000);
const agg = {};
for (const e of main) {
  agg[e.name] = agg[e.name] ?? { n: 0, ms: 0, max: 0 };
  agg[e.name].n++;
  agg[e.name].ms += e.dur / 1000;
  agg[e.name].max = Math.max(agg[e.name].max, e.dur / 1000);
}
console.log(counts);
for (const [k, v] of Object.entries(agg)
  .sort((a, b) => b[1].ms - a[1].ms)
  .slice(0, 12))
  console.log(k.padEnd(28), v.n, Math.round(v.ms) + "ms", "max " + Math.round(v.max));
const lay = events
  .filter((e) => e.name === "UpdateLayoutTree" && e.dur > 2000)
  .map((e) => [Math.round(e.dur / 1000), e.args?.elementCount ?? e.args?.data?.elementCount]);
console.log("style recalcs (ms, elements):", JSON.stringify(lay));
const l2 = events
  .filter((e) => e.name === "Layout" && e.dur > 2000)
  .map((e) => [
    Math.round(e.dur / 1000),
    e.args?.beginData?.dirtyObjects,
    e.args?.beginData?.totalObjects,
  ]);
console.log("layouts (ms, dirty, total):", JSON.stringify(l2));
await browser.close();
