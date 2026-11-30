// Shared helpers for the Avanti perf audit (Playwright + CDP, Chrome stable).
import { chromium } from "../../../node_modules/.pnpm/node_modules/playwright/index.mjs";

export const BASE = process.env.BASE ?? "http://localhost:3412";
export const DEMO = { email: "operatore@demo.avanti.local", password: "DemoAvanti2027!" };

// Chrome DevTools "Fast 3G" preset (latency already includes the 3.75 multiplier DevTools uses).
export const PROFILES = {
  laptop: { viewport: { width: 1440, height: 900 }, dpr: 1, mobile: false, cpu: 1, net: null },
  phone: {
    viewport: { width: 412, height: 823 },
    dpr: 2.625,
    mobile: true,
    cpu: 4,
    net: {
      latency: 562.5,
      downloadThroughput: (1.44 * 1024 * 1024) / 8,
      uploadThroughput: (675 * 1024) / 8,
    },
  },
};

export async function launch() {
  return chromium.launch({ channel: "chrome", headless: true });
}

export async function newContext(browser, profileName, extra = {}) {
  const p = PROFILES[profileName];
  return browser.newContext({
    viewport: p.viewport,
    deviceScaleFactor: p.dpr,
    isMobile: p.mobile,
    hasTouch: p.mobile,
    userAgent: p.mobile
      ? "Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
      : undefined,
    locale: "it-IT",
    ...extra,
  });
}

export async function throttle(page, profileName) {
  const p = PROFILES[profileName];
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: false });
  if (p.net) await cdp.send("Network.emulateNetworkConditions", { offline: false, ...p.net });
  if (p.cpu > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: p.cpu });
  return cdp;
}

export async function apiLogin(context) {
  for (let i = 0; i < 6; i++) {
    const r = await context.request.post(`${BASE}/api/auth/login`, {
      headers: { Origin: BASE },
      data: DEMO,
    });
    if (r.status() !== 429) {
      if (!r.ok()) throw new Error(`login ${r.status()} ${await r.text()}`);
      return;
    }
    await new Promise((res) =>
      setTimeout(res, (Number(r.headers()["retry-after"] ?? 60) + 1) * 1000),
    );
  }
  throw new Error("login limit");
}

// Observers installed before any page script: LCP with its element, CLS with its sources,
// long tasks, event timing for INP.
export const OBSERVERS = `
(() => {
  const describe = (n) => {
    if (!n) return null;
    if (n.nodeType === 3) n = n.parentElement;
    if (!n || !n.tagName) return null;
    const id = n.id ? '#' + n.id : '';
    const cls = typeof n.className === 'string' && n.className ? '.' + n.className.trim().split(/\\s+/).slice(0, 3).join('.') : '';
    const text = (n.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 50);
    return n.tagName.toLowerCase() + id + cls + (text ? ' «' + text + '»' : '');
  };
  const w = window.__perf = { lcp: [], cls: [], long: [], events: [], fcp: null };
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) w.lcp.push({ t: e.startTime, size: e.size, el: describe(e.element), url: e.url || null }); }).observe({ type: 'largest-contentful-paint', buffered: true }); } catch {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) w.cls.push({ t: e.startTime, v: e.value, src: (e.sources || []).map((s) => ({ el: describe(s.node), from: s.previousRect && [Math.round(s.previousRect.x), Math.round(s.previousRect.y), Math.round(s.previousRect.width), Math.round(s.previousRect.height)], to: s.currentRect && [Math.round(s.currentRect.x), Math.round(s.currentRect.y), Math.round(s.currentRect.width), Math.round(s.currentRect.height)] })) }); }).observe({ type: 'layout-shift', buffered: true }); } catch {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) w.long.push({ t: e.startTime, d: e.duration }); }).observe({ type: 'longtask', buffered: true }); } catch {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.name === 'first-contentful-paint') w.fcp = e.startTime; }).observe({ type: 'paint', buffered: true }); } catch {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.interactionId) w.events.push({ name: e.name, d: e.duration, input: e.processingStart - e.startTime, proc: e.processingEnd - e.processingStart, pres: e.startTime + e.duration - e.processingEnd, target: describe(e.target), id: e.interactionId }); }).observe({ type: 'event', buffered: true, durationThreshold: 16 }); } catch {}
})();
`;

/** Records transferred bytes by type from CDP Network events. */
export function recordNetwork(cdp) {
  const reqs = new Map();
  cdp.on("Network.responseReceived", (e) => {
    const r = reqs.get(e.requestId) ?? {};
    reqs.set(e.requestId, {
      ...r,
      url: e.response.url,
      type: e.type,
      mime: e.response.mimeType,
      status: e.response.status,
      headers: e.response.headers,
      fromCache: e.response.fromDiskCache,
    });
  });
  cdp.on("Network.loadingFinished", (e) => {
    const r = reqs.get(e.requestId);
    if (r) r.bytes = e.encodedDataLength;
  });
  cdp.on("Network.requestWillBeSent", (e) => {
    const r = reqs.get(e.requestId) ?? {};
    reqs.set(e.requestId, { ...r, url: e.request.url, type: e.type, start: e.timestamp });
  });
  return reqs;
}

export function summarizeNetwork(reqs) {
  const by = { js: 0, css: 0, font: 0, img: 0, doc: 0, fetch: 0, other: 0 };
  const count = { js: 0, css: 0, font: 0, img: 0, doc: 0, fetch: 0, other: 0 };
  const fonts = [];
  for (const r of reqs.values()) {
    if (!r.url || r.url.startsWith("data:")) continue;
    const k =
      r.type === "Script"
        ? "js"
        : r.type === "Stylesheet"
          ? "css"
          : r.type === "Font"
            ? "font"
            : r.type === "Image"
              ? "img"
              : r.type === "Document"
                ? "doc"
                : r.type === "Fetch" || r.type === "XHR"
                  ? "fetch"
                  : "other";
    by[k] += r.bytes ?? 0;
    count[k]++;
    if (k === "font")
      fonts.push({ url: r.url.split("/").pop(), kb: Math.round((r.bytes ?? 0) / 1024) });
  }
  const total = Object.values(by).reduce((a, b) => a + b, 0);
  const requests = Object.values(count).reduce((a, b) => a + b, 0);
  const kb = (n) => Math.round(n / 1024);
  return {
    kb: Object.fromEntries(Object.entries(by).map(([k, v]) => [k, kb(v)])),
    count,
    totalKb: kb(total),
    requests,
    fonts,
  };
}

export function tbt(perf, until) {
  const start = perf.fcp ?? 0;
  return Math.round(
    perf.long
      .filter((t) => t.t + t.d > start && t.t < until)
      .reduce((s, t) => s + Math.max(0, t.d - 50), 0),
  );
}
