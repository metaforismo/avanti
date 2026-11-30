// Mobile menu focus, empty citizen submit, non-text contrast (1.4.11) light/dark, forced colors.
import { BASE, apiLogin, launch, newContext } from "./lib.mjs";
const SHOTS = new URL("./shots/", import.meta.url).pathname;
const browser = await launch();

{
  const ctx = await newContext(browser, "phone");
  const page = await ctx.newPage();
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Apri menu" }).click();
  await page.waitForTimeout(500);
  const stops = [];
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    stops.push(
      await page.evaluate(() => {
        const a = document.activeElement;
        return (
          (a.closest("#mobile-nav")
            ? "menu:"
            : a.closest("header")
              ? "header:"
              : a.closest("[inert]")
                ? "INERT:"
                : "altro:") +
          a.tagName.toLowerCase() +
          "«" +
          (a.getAttribute("aria-label") || a.textContent || "").trim().slice(0, 18) +
          "»"
        );
      }),
    );
  }
  console.log("menu mobile, Tab ×12:", stops.join(" → "));
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  console.log(
    "menu mobile, dopo Esc:",
    await page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
  );
  await ctx.close();
}
{
  const ctx = await newContext(browser, "phone");
  const r = await ctx.request.post(`${BASE}/api/intake`, {
    headers: { Origin: BASE },
    data: { officeSlug: "demo-milano-centro", language: "it", privacyAccepted: true },
  });
  const { token } = await r.json();
  const page = await ctx.newPage();
  await page.goto(`${BASE}/pratica/${token}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  await page.getByRole("button", { name: "Continua" }).click();
  await page.waitForTimeout(700);
  await page.screenshot({ path: SHOTS + "pratica-continua-vuoto.png" });
  console.log(
    "invio vuoto: focus su",
    await page.evaluate(
      () =>
        document.activeElement?.tagName +
        " " +
        (document.activeElement?.getAttribute("aria-describedby") ?? ""),
    ),
    "| aria-disabled:",
    await page.getByRole("button", { name: "Continua" }).getAttribute("aria-disabled"),
  );
  await ctx.close();
}

// Non-text contrast: control boundaries against what is around them.
const CONTRAST = () => {
  const parse = (c) => {
    const m = c.match(/rgba?\(([^)]+)\)/);
    if (!m) {
      const o = c.match(/oklch|lab|color\(/);
      return o ? null : null;
    }
    const p = m[1]
      .split(/[ ,/]+/)
      .filter(Boolean)
      .map(Number);
    return { r: p[0], g: p[1], b: p[2], a: p[3] ?? 1 };
  };
  const toRgb = (c) => {
    const cv = document.createElement("canvas").getContext("2d");
    cv.fillStyle = c;
    cv.fillRect(0, 0, 1, 1);
    const d = cv.getImageData(0, 0, 1, 1).data;
    return { r: d[0], g: d[1], b: d[2], a: d[3] / 255 };
  };
  const lum = ({ r, g, b }) => {
    const f = (v) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const ratio = (a, b) => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };
  const bgOf = (el) => {
    let n = el;
    while (n) {
      const c = toRgb(getComputedStyle(n).backgroundColor);
      if (c.a > 0.5) return c;
      n = n.parentElement;
    }
    return toRgb(getComputedStyle(document.body).backgroundColor);
  };
  const out = [];
  const vis = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
  };
  for (const el of [
    ...document.querySelectorAll(
      "input:not([type=hidden]):not([type=range]):not([type=checkbox]):not([type=radio]),textarea,select",
    ),
  ].filter(vis)) {
    const cs = getComputedStyle(el);
    const border = toRgb(cs.borderTopColor),
      bw = parseFloat(cs.borderTopWidth);
    const own = toRgb(cs.backgroundColor);
    const outer = bgOf(el.parentElement);
    const best = Math.max(
      bw > 0 ? ratio(border, outer) : 0,
      own.a > 0.5 ? ratio(own, outer) : 0,
      cs.boxShadow !== "none" ? 0 : 0,
    );
    out.push({
      kind: "campo",
      el:
        el.tagName.toLowerCase() +
        "«" +
        (el.getAttribute("aria-label") || el.name || el.placeholder || "").slice(0, 20) +
        "»",
      ratio: +best.toFixed(2),
      border: cs.borderTopColor,
      bw,
      shadow: cs.boxShadow !== "none",
    });
  }
  for (const el of [
    ...document.querySelectorAll(
      "[role=switch],input[type=checkbox],[role=checkbox],input[type=radio]",
    ),
  ].filter(vis)) {
    const target = el.matches("input") ? el : el;
    const cs = getComputedStyle(target);
    const outer = bgOf(target.parentElement);
    const fill = toRgb(cs.backgroundColor),
      border = toRgb(cs.borderTopColor);
    const r = Math.max(
      fill.a > 0.5 ? ratio(fill, outer) : 0,
      parseFloat(cs.borderTopWidth) > 0 ? ratio(border, outer) : 0,
    );
    out.push({
      kind: el.getAttribute("role") || el.type,
      el: (el.getAttribute("aria-label") || el.id || "").slice(0, 24),
      checked: el.getAttribute("aria-checked") ?? el.checked,
      ratio: +r.toFixed(2),
      appearance: cs.appearance,
    });
  }
  return out;
};

const pages = [
  { path: "/", profile: "laptop" },
  { path: "/s/demo-milano-centro", profile: "phone" },
  { path: "/console/accedi", profile: "laptop" },
  { path: "/console", profile: "laptop", auth: true },
  { path: "/console/impostazioni", profile: "laptop", auth: true },
];
const setup = await browser.newContext();
await apiLogin(setup);
const storage = await setup.storageState();
await setup.close();
for (const p of pages)
  for (const scheme of ["light", "dark"]) {
    const ctx = await newContext(browser, p.profile, {
      colorScheme: scheme,
      reducedMotion: "reduce",
      ...(p.auth ? { storageState: storage } : {}),
    });
    const page = await ctx.newPage();
    await page.goto(BASE + p.path, { waitUntil: "networkidle" });
    await page.waitForTimeout(800);
    if (p.path === "/") {
      // Turn one switch off to measure the off track too.
      const sw = page.getByRole("switch").nth(1);
      await sw.scrollIntoViewIfNeeded();
      await sw.click();
      await page.waitForTimeout(400);
    }
    const res = await page.evaluate(CONTRAST);
    const low = res.filter((r) => r.ratio < 3);
    const uniq = new Map();
    for (const r of res) uniq.set(r.kind + r.el + r.checked, r);
    console.log(
      `${p.path} [${scheme}] controlli ${res.length}, sotto 3:1: ${low.length}`,
      JSON.stringify([...uniq.values()].slice(0, 8)),
    );
    await ctx.close();
  }

// Forced colors: are the drawn controls still drawn?
for (const [path, profile, sel, name, auth] of [
  ["/", "laptop", "[role=switch]", "fc-switch", false],
  ["/", "laptop", "input[type=range]", "fc-slider", false],
  ["/s/demo-milano-centro", "phone", "main", "fc-sportello", false],
  ["/console", "laptop", "main", "fc-coda", true],
]) {
  const ctx = await newContext(browser, profile, {
    forcedColors: "active",
    reducedMotion: "reduce",
    ...(auth ? { storageState: storage } : {}),
  });
  const page = await ctx.newPage();
  await page.goto(BASE + path, { waitUntil: "networkidle" });
  await page.waitForTimeout(600);
  const el = page.locator(sel).first();
  await el.scrollIntoViewIfNeeded();
  if (sel === "[role=switch]") {
    const ul = page.locator("ul:has([role=switch])").first();
    await page.getByRole("switch").nth(1).click();
    await page.waitForTimeout(400);
    await ul.screenshot({ path: SHOTS + name + ".png" });
  } else if (sel === "main") await page.screenshot({ path: SHOTS + name + ".png" });
  else await el.locator("xpath=..").screenshot({ path: SHOTS + name + ".png" });
  await ctx.close();
}
await browser.close();
