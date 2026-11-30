// Loading metrics per route and profile. Usage: node load.mjs [runs] [only-route-substring]
import { writeFileSync } from "node:fs";
import {
  BASE,
  OBSERVERS,
  apiLogin,
  launch,
  newContext,
  recordNetwork,
  summarizeNetwork,
  tbt,
  throttle,
} from "./lib.mjs";

const RUNS = Number(process.argv[2] ?? 3);
const ONLY = process.argv[3];
const browser = await launch();

// Fixtures: a fresh citizen case token and a dossier id.
const setup = await browser.newContext();
const intake = await setup.request.post(`${BASE}/api/intake`, {
  headers: { Origin: BASE },
  data: { officeSlug: "demo-milano-centro", language: "it", privacyAccepted: true },
});
const { token } = await intake.json();
await apiLogin(setup);
const storage = await setup.storageState();
const list = await (await setup.request.get(`${BASE}/api/cases?status=ready`)).json();
const caseId = (list.items ?? list.cases ?? list)[0]?.id;
await setup.close();

const ROUTES = [
  { name: "/", path: "/" },
  { name: "/sicurezza", path: "/sicurezza" },
  { name: "/s/<sportello>", path: "/s/demo-milano-centro" },
  {
    name: "/pratica/<token>",
    path: `/pratica/${token}`,
    ready: 'main h1, main h2, [role="heading"]',
  },
  { name: "/console/accedi", path: "/console/accedi" },
  { name: "coda /console", path: "/console", auth: true },
  { name: "fascicolo", path: `/console/pratiche/${caseId}`, auth: true },
  { name: "/console/metriche", path: "/console/metriche", auth: true },
];

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

const results = [];
for (const route of ROUTES) {
  if (ONLY && !route.name.includes(ONLY)) continue;
  for (const profile of ["laptop", "phone"]) {
    const runs = [];
    for (let i = 0; i < RUNS; i++) {
      const context = await newContext(
        browser,
        profile,
        route.auth ? { storageState: storage } : {},
      );
      const page = await context.newPage();
      await page.addInitScript(OBSERVERS);
      const cdp = await throttle(page, profile);
      const reqs = recordNetwork(cdp);
      const t0 = Date.now();
      await page.goto(BASE + route.path, { waitUntil: "load", timeout: 120_000 });
      await page.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => {});
      await page.waitForTimeout(profile === "phone" ? 3000 : 1500);
      const wall = Date.now() - t0;
      const perf = await page.evaluate(() => {
        const nav = performance.getEntriesByType("navigation")[0];
        return {
          ...window.__perf,
          ttfb: nav.responseStart,
          dcl: nav.domContentLoadedEventEnd,
          load: nav.loadEventEnd,
        };
      });
      const lcp = perf.lcp.at(-1);
      const net = summarizeNetwork(reqs);
      runs.push({
        ttfb: Math.round(perf.ttfb),
        fcp: Math.round(perf.fcp ?? 0),
        lcp: Math.round(lcp?.t ?? 0),
        lcpEl: lcp?.el ?? null,
        lcpUrl: lcp?.url ?? null,
        cls: Number(perf.cls.reduce((s, e) => s + e.v, 0).toFixed(4)),
        clsSrc: perf.cls.filter((e) => e.v > 0.001),
        tbt: tbt(perf, perf.load + 5000),
        longest: Math.round(Math.max(0, ...perf.long.map((l) => l.d))),
        load: Math.round(perf.load),
        wall,
        net,
      });
      await context.close();
    }
    const pick = (k) => median(runs.map((r) => r[k]));
    const summary = {
      route: route.name,
      profile,
      ttfb: pick("ttfb"),
      fcp: pick("fcp"),
      lcp: pick("lcp"),
      lcpEl: runs.map((r) => r.lcpEl),
      cls: pick("cls"),
      tbt: pick("tbt"),
      longest: pick("longest"),
      load: pick("load"),
      net: runs[0].net,
      clsSrc: runs.map((r) => r.clsSrc),
      all: runs.map(({ net, clsSrc, ...r }) => r),
    };
    results.push(summary);
    console.log(
      `${route.name.padEnd(20)} ${profile.padEnd(6)} FCP ${summary.fcp} LCP ${summary.lcp} CLS ${summary.cls} TBT ${summary.tbt} | JS ${summary.net.kb.js}KB CSS ${summary.net.kb.css}KB font ${summary.net.kb.font}KB img ${summary.net.kb.img}KB tot ${summary.net.totalKb}KB req ${summary.net.requests} | LCP el: ${summary.lcpEl[0]}`,
    );
  }
}
writeFileSync(
  new URL(`./load-${ONLY ?? "all"}.json`, import.meta.url),
  JSON.stringify(results, null, 2),
);
await browser.close();
