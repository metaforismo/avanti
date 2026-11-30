// Accessibility beyond the e2e axe run: axe (all impacts, light + dark), tab order and visible
// focus, headings, landmarks, lang/dir, target sizes, reflow at 320 px, reduced motion leftovers.
// node a11y.mjs > a11y.json
import { readFileSync, writeFileSync } from "node:fs";
import { BASE, apiLogin, launch, newContext } from "./lib.mjs";

const AXE = readFileSync(
  new URL(
    "../../../node_modules/.pnpm/axe-core@4.13.0/node_modules/axe-core/axe.min.js",
    import.meta.url,
  ),
  "utf8",
);
const browser = await launch();

const setup = await browser.newContext();
const intake = await setup.request.post(`${BASE}/api/intake`, {
  headers: { Origin: BASE },
  data: { officeSlug: "demo-milano-centro", language: "it", privacyAccepted: true },
});
const { token } = await intake.json();
await apiLogin(setup);
const storage = await setup.storageState();
const ready = await (await setup.request.get(`${BASE}/api/cases?status=ready`)).json();
await setup.close();

const ROUTES = [
  { name: "/", path: "/", min: 24 },
  { name: "/sicurezza", path: "/sicurezza", min: 24 },
  { name: "/s/<sportello>", path: "/s/demo-milano-centro", min: 44, citizen: true },
  { name: "/pratica/<token>", path: `/pratica/${token}`, min: 44, citizen: true },
  { name: "/console/accedi", path: "/console/accedi", min: 24 },
  { name: "coda", path: "/console", min: 24, auth: true },
  { name: "fascicolo", path: `/console/pratiche/${ready.items[0].id}`, min: 24, auth: true },
  { name: "metriche", path: "/console/metriche", min: 24, auth: true },
];

async function settle(page) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page
    .waitForFunction(() => !document.querySelector('[aria-busy="true"]'), null, { timeout: 30000 })
    .catch(() => {});
  await page.waitForTimeout(800);
}

async function axe(page) {
  await page.addScriptTag({ content: AXE });
  return page.evaluate(async () => {
    const r = await window.axe.run(document, {
      runOnly: {
        type: "tag",
        values: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa", "best-practice"],
      },
    });
    return r.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      n: v.nodes.length,
      help: v.help,
      nodes: v.nodes.slice(0, 4).map((n) => ({
        t: n.target.join(" "),
        s: n.failureSummary?.split("\n").slice(1, 2).join(" ").slice(0, 160),
      })),
    }));
  });
}

const STATIC = () => {
  const vis = (el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none";
  };
  const desc = (el) =>
    el.tagName.toLowerCase() +
    (el.id ? "#" + el.id : "") +
    " «" +
    (el.getAttribute("aria-label") || el.textContent || el.getAttribute("title") || el.value || "")
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, 40) +
    "»";
  const headings = [...document.querySelectorAll("h1,h2,h3,h4,h5,h6,[role=heading]")]
    .filter(vis)
    .map((h) => [
      Number(h.getAttribute("aria-level") || h.tagName[1]),
      (h.textContent || "").trim().slice(0, 40),
    ]);
  const skips = [];
  for (let i = 1; i < headings.length; i++)
    if (headings[i][0] > headings[i - 1][0] + 1)
      skips.push(`${headings[i - 1][0]}→${headings[i][0]} «${headings[i][1]}»`);
  const landmarks = {
    main: document.querySelectorAll("main,[role=main]").length,
    banner: [...document.querySelectorAll("header,[role=banner]")].filter(
      (h) => !h.closest("main,article,aside,section,nav"),
    ).length,
    contentinfo: [...document.querySelectorAll("footer,[role=contentinfo]")].filter(
      (h) => !h.closest("main,article,aside,section,nav"),
    ).length,
    nav: document.querySelectorAll("nav,[role=navigation]").length,
    unnamedNav: [...document.querySelectorAll("nav")].filter(
      (n) => !n.getAttribute("aria-label") && !n.getAttribute("aria-labelledby"),
    ).length,
    h1: headings.filter((h) => h[0] === 1).length,
  };
  const controls = [
    ...document.querySelectorAll(
      "a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=switch],[role=tab],[role=link],[role=checkbox],[role=radio],[role=option],[tabindex]:not([tabindex='-1'])",
    ),
  ].filter(vis);
  const small = [];
  for (const c of controls) {
    const r = c.getBoundingClientRect();
    if (c.closest("[aria-hidden=true],[inert]")) continue;
    const inline =
      c.tagName === "A" && getComputedStyle(c).display === "inline" && c.closest("p,li,dd,td");
    if (c.matches("input[type=checkbox],input[type=radio]") && c.labels?.length) continue;
    small.push({ el: desc(c), w: Math.round(r.width), h: Math.round(r.height), inline: !!inline });
  }
  const live = [
    ...document.querySelectorAll("[aria-live],[role=status],[role=alert],[role=log],output"),
  ].map(
    (n) =>
      n.tagName.toLowerCase() +
      "[" +
      (n.getAttribute("role") || "") +
      (n.getAttribute("aria-live") ? " live=" + n.getAttribute("aria-live") : "") +
      "] «" +
      (n.textContent || "").trim().slice(0, 30) +
      "»",
  );
  const unnamed = controls
    .filter((c) => {
      const name = (
        c.getAttribute("aria-label") ||
        c.getAttribute("aria-labelledby") ||
        c.textContent ||
        c.getAttribute("title") ||
        (c.labels && c.labels.length) ||
        c.getAttribute("placeholder") ||
        c.getAttribute("alt") ||
        ""
      )
        .toString()
        .trim();
      return !name && !c.querySelector("img[alt]:not([alt=''])");
    })
    .map(desc);
  return {
    lang: document.documentElement.lang,
    dir: document.documentElement.dir || "(none)",
    title: document.title,
    headings: headings.length,
    skips,
    landmarks,
    small,
    live,
    unnamed,
    controls: controls.length,
  };
};

async function tabWalk(page, n = 60) {
  const out = [];
  await page.evaluate(() => {
    document.activeElement?.blur();
    window.scrollTo(0, 0);
  });
  await page.mouse.click(1, 1).catch(() => {});
  for (let i = 0; i < n; i++) {
    await page.keyboard.press("Tab");
    const f = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const ring =
        (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0) ||
        (cs.boxShadow && cs.boxShadow !== "none");
      // Focus drawn by a descendant or ::after, or by a parent's :focus-within, is invisible to this probe.
      const within = el.parentElement && getComputedStyle(el.parentElement).boxShadow !== "none";
      const after =
        getComputedStyle(el, "::after").outlineStyle !== "none" ||
        getComputedStyle(el, "::after").boxShadow !== "none";
      const onScreen = r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
      return {
        el:
          el.tagName.toLowerCase() +
          " «" +
          (el.getAttribute("aria-label") || el.textContent || el.value || "")
            .trim()
            .replace(/\s+/g, " ")
            .slice(0, 36) +
          "»",
        ring: !!(ring || within || after),
        onScreen,
        hidden: !!el.closest("[aria-hidden=true]"),
        inert: !!el.closest("[inert]"),
      };
    });
    if (!f) {
      out.push({ el: "(body)" });
      continue;
    }
    if (out.length && out.at(-1).el === f.el) break;
    out.push(f);
  }
  return out;
}

const report = [];
for (const route of ROUTES) {
  const entry = { route: route.name };
  for (const scheme of ["light", "dark"]) {
    const ctx = await newContext(browser, route.citizen ? "phone" : "laptop", {
      colorScheme: scheme,
      reducedMotion: "reduce",
      ...(route.auth ? { storageState: storage } : {}),
    });
    const page = await ctx.newPage();
    await page.goto(BASE + route.path, { waitUntil: "load" });
    await settle(page);
    entry[`axe_${scheme}`] = await axe(page);
    if (scheme === "light") {
      const s = await page.evaluate(STATIC);
      s.small = s.small.filter((c) => !c.inline && (c.w < route.min || c.h < route.min));
      entry.static = s;
      entry.tab = await tabWalk(page);
      // Reduced motion: anything still invisible after a full scroll?
      entry.hiddenAfterScroll = await page.evaluate(async () => {
        for (let y = 0; y < document.documentElement.scrollHeight; y += 400) {
          window.scrollTo(0, y);
          await new Promise((r) => setTimeout(r, 30));
        }
        await new Promise((r) => setTimeout(r, 600));
        return [...document.querySelectorAll("main *")]
          .filter((n) => {
            const cs = getComputedStyle(n);
            return (
              cs.opacity === "0" &&
              !n.closest("[aria-hidden=true],[data-off],.sr-only") &&
              (n.textContent || "").trim().length > 3 &&
              n.getBoundingClientRect().height > 0
            );
          })
          .slice(0, 8)
          .map(
            (n) =>
              n.tagName.toLowerCase() +
              "." +
              String(n.className).split(" ").slice(0, 2).join(".") +
              " «" +
              n.textContent.trim().slice(0, 30) +
              "»",
          );
      });
    }
    await ctx.close();
  }
  // Reflow: 320 CSS px wide (400 % of 1280).
  {
    const ctx = await browser.newContext({
      viewport: { width: 320, height: 640 },
      locale: "it-IT",
      ...(route.auth ? { storageState: storage } : {}),
    });
    const page = await ctx.newPage();
    await page.goto(BASE + route.path, { waitUntil: "load" });
    await settle(page);
    entry.reflow320 = await page.evaluate(() => {
      const W = document.documentElement.clientWidth;
      const over = [...document.querySelectorAll("body *")].filter((n) => {
        const r = n.getBoundingClientRect();
        if (r.width === 0 || n.closest("[aria-hidden=true],.sr-only")) return false;
        let p = n.parentElement;
        while (p) {
          const o = getComputedStyle(p).overflowX;
          if (o === "auto" || o === "scroll" || o === "hidden" || o === "clip") return false;
          p = p.parentElement;
        }
        return r.right > W + 1 || r.left < -1;
      });
      return {
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: W,
        overflowing: over
          .slice(0, 6)
          .map(
            (n) =>
              n.tagName.toLowerCase() +
              "." +
              String(n.className).split(" ").slice(0, 3).join(".") +
              " right=" +
              Math.round(n.getBoundingClientRect().right) +
              " «" +
              (n.textContent || "").trim().slice(0, 25) +
              "»",
          ),
      };
    });
    await ctx.close();
  }
  report.push(entry);
  console.error("done", route.name);
}
writeFileSync(new URL("./a11y.json", import.meta.url), JSON.stringify(report, null, 1));
await browser.close();
