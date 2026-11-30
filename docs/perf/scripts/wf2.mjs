// Phone-profile waterfall incl. static assets: node wf2.mjs <path|dossier|pratica> [auth]
import { readFileSync } from "node:fs";
import { BASE, apiLogin, launch, newContext, OBSERVERS, throttle, recordNetwork } from "./lib.mjs";
const browser = await launch();
const ctx = await newContext(browser, "phone");
let path = process.argv[2];
if (process.argv[3] === "auth") await apiLogin(ctx);
if (path === "dossier") {
  const l = await (await ctx.request.get(`${BASE}/api/cases?status=ready`)).json();
  path = `/console/pratiche/${(l.items ?? l)[0].id}`;
}
if (path === "pratica")
  path = `/pratica/${readFileSync(new URL("./token.txt", import.meta.url), "utf8").trim()}`;
const page = await ctx.newPage();
await page.addInitScript(OBSERVERS);
const cdp = await throttle(page, "phone");
const rows = [];
let t0;
cdp.on("Network.requestWillBeSent", (e) => {
  if (!t0) t0 = e.timestamp;
  rows.push({
    id: e.requestId,
    url: e.request.url,
    start: e.timestamp,
    prio: e.request.initialPriority,
  });
});
cdp.on("Network.loadingFinished", (e) => {
  const r = rows.find((x) => x.id === e.requestId);
  if (r) {
    r.end = e.timestamp;
    r.kb = Math.round(e.encodedDataLength / 1024);
  }
});
await page.goto(BASE + path, { waitUntil: "load", timeout: 120000 });
await page.waitForLoadState("networkidle").catch(() => {});
await page.waitForTimeout(3000);
const perf = await page.evaluate(() => ({
  ...window.__perf,
  fp: performance.getEntriesByName("first-paint")[0]?.startTime,
}));
for (const r of rows) {
  const u = new URL(r.url);
  console.log(
    String(Math.round((r.start - t0) * 1000)).padStart(6),
    String(r.end ? Math.round((r.end - t0) * 1000) : -1).padStart(6),
    String(r.kb ?? "").padStart(4) + "KB",
    (r.prio ?? "").padEnd(8),
    (u.pathname.replace(/[A-Za-z0-9_-]{30,}/g, ":tok") + (u.search ? "?…" : "")).slice(0, 80),
  );
}
console.log(
  "FP",
  Math.round(perf.fp),
  "FCP",
  Math.round(perf.fcp),
  "LCP",
  JSON.stringify(perf.lcp.map((l) => [Math.round(l.t), l.el])),
);
await browser.close();
