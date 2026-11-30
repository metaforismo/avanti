// Request waterfall for one route (laptop, no throttling): node waterfall.mjs <path|dossier> [auth]
import { BASE, apiLogin, launch, newContext, OBSERVERS } from "./lib.mjs";
const browser = await launch();
const ctx = await newContext(browser, process.argv[3] === "phone" ? "phone" : "laptop");
await apiLogin(ctx);
let path = process.argv[2];
if (path === "dossier") {
  const list = await (await ctx.request.get(`${BASE}/api/cases?status=ready`)).json();
  path = `/console/pratiche/${(list.items ?? list)[0].id}`;
}
const page = await ctx.newPage();
await page.addInitScript(OBSERVERS);
const t0 = Date.now();
const rows = [];
page.on("requestfinished", async (req) => {
  const t = req.timing();
  const u = new URL(req.url());
  if (u.pathname.startsWith("/_next/static")) return;
  rows.push({
    at: Date.now() - t0,
    path: u.pathname.replace(/[0-9a-f-]{36}/g, ":id") + (u.search ? "?…" : ""),
    ms: Math.round(t.responseEnd),
    type: req.resourceType(),
  });
});
await page.goto(BASE + path, { waitUntil: "networkidle" });
await page.waitForTimeout(3000);
const perf = await page.evaluate(() => window.__perf);
for (const r of rows.sort((a, b) => a.at - b.at))
  console.log(String(r.at).padStart(6), String(r.ms).padStart(6), r.type.padEnd(8), r.path);
console.log("LCP", JSON.stringify(perf.lcp.map((l) => [Math.round(l.t), l.el])));
await browser.close();
