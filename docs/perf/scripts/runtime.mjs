// Main-thread work while scrolling a page: node runtime.mjs <path> <laptop|phone> [auth]
// Reports frame times (rAF), long tasks, and trace totals for Layout / Paint / style / script,
// plus every animation seen during the scroll with the properties it animates.
import { BASE, OBSERVERS, apiLogin, launch, newContext } from "./lib.mjs";

const [path, profile = "phone", auth] = process.argv.slice(2);
const browser = await launch();
const ctx = await newContext(browser, profile);
if (auth) await apiLogin(ctx);
const page = await ctx.newPage();
await page.addInitScript(OBSERVERS);
await page.goto(BASE + path, { waitUntil: "networkidle" });
await page.waitForTimeout(2500);
const cdp = await ctx.newCDPSession(page);
if (profile === "phone") await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });

const events = [];
cdp.on("Tracing.dataCollected", (e) => events.push(...e.value));
const done = new Promise((r) => cdp.once("Tracing.tracingComplete", r));
await cdp.send("Tracing.start", {
  categories: "devtools.timeline,disabled-by-default-devtools.timeline,blink.user_timing",
  transferMode: "ReportEvents",
});

const result = await page.evaluate(async () => {
  const frames = [];
  const anims = new Map();
  let last = performance.now();
  const total = document.documentElement.scrollHeight - innerHeight;
  const start = performance.now();
  const duration = 8000;
  const longBefore = window.__perf.long.length;
  await new Promise((resolve) => {
    const step = (now) => {
      frames.push(now - last);
      last = now;
      const t = Math.min(1, (now - start) / duration);
      window.scrollTo(0, total * t);
      for (const a of document.getAnimations()) {
        const el = a.effect?.target;
        const key =
          (a.animationName || a.transitionProperty || a.constructor.name) +
          " @" +
          (el?.className?.toString().split(" ").slice(0, 3).join(".") ?? "");
        if (!anims.has(key)) {
          const props = new Set();
          for (const kf of a.effect?.getKeyframes?.() ?? [])
            for (const k of Object.keys(kf))
              if (!["offset", "easing", "composite", "computedOffset"].includes(k)) props.add(k);
          anims.set(key, {
            props: [...props],
            iterations: a.effect?.getComputedTiming().iterations,
          });
        }
      }
      if (t < 1) requestAnimationFrame(step);
      else resolve();
    };
    requestAnimationFrame(step);
  });
  frames.shift();
  const sorted = [...frames].sort((a, b) => a - b);
  const long = window.__perf.long.slice(longBefore);
  return {
    frames: frames.length,
    p50: Math.round(sorted[Math.floor(sorted.length / 2)]),
    p95: Math.round(sorted[Math.floor(sorted.length * 0.95)]),
    max: Math.round(sorted.at(-1)),
    over33: frames.filter((f) => f > 33.4).length,
    longTasks: long.length,
    longMax: Math.round(Math.max(0, ...long.map((l) => l.d))),
    anims: [...anims.entries()].map(([k, v]) => ({ k, ...v })),
    willChange: [...document.querySelectorAll("*")]
      .filter((n) => getComputedStyle(n).willChange !== "auto")
      .map(
        (n) =>
          n.tagName.toLowerCase() +
          "." +
          String(n.className).split(" ").slice(0, 3).join(".") +
          " → " +
          getComputedStyle(n).willChange,
      )
      .slice(0, 20),
  };
});
await cdp.send("Tracing.end");
await done;

const main = events.filter((e) => e.ph === "X" && e.dur);
const sum = (name) => {
  const xs = main.filter((e) => e.name === name);
  return { n: xs.length, ms: Math.round(xs.reduce((s, e) => s + e.dur, 0) / 1000) };
};
console.log(
  JSON.stringify(
    {
      path,
      profile,
      ...result,
      trace: {
        Layout: sum("Layout"),
        UpdateLayoutTree: sum("UpdateLayoutTree"),
        Paint: sum("Paint"),
        PrePaint: sum("PrePaint"),
        Layerize: sum("Layerize"),
        FunctionCall: sum("FunctionCall"),
        EventDispatch: sum("EventDispatch"),
        FireAnimationFrame: sum("FireAnimationFrame"),
        TimerFire: sum("TimerFire"),
        IntersectionObserverController: sum("IntersectionObserverController::computeIntersections"),
      },
    },
    null,
    1,
  ),
);
await browser.close();
