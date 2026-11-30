// Focus traps, focus visibility, lang/dir in portals, live regions. node a11y2.mjs
import { BASE, apiLogin, launch, newContext } from "./lib.mjs";

const OUT = new URL("./shots/", import.meta.url).pathname;
import { mkdirSync } from "node:fs";
mkdirSync(OUT, { recursive: true });
const browser = await launch();
const log = (...a) => console.log(...a);

async function newCase(ctx, language = "it", story) {
  const r = await ctx.request.post(`${BASE}/api/intake`, {
    headers: { Origin: BASE },
    data: { officeSlug: "demo-milano-centro", language, privacyAccepted: true },
  });
  const { token } = await r.json();
  if (story)
    await ctx.request.post(`${BASE}/api/c/${token}/turn`, {
      headers: { Origin: BASE },
      data: { type: "text", text: story },
    });
  return token;
}

/** Tabs n times inside an open dialog and reports where focus went; then Escape and where it lands. */
async function trap(page, label, open, n = 25) {
  const trigger = await open();
  await page.waitForTimeout(500);
  const dlg = await page.evaluate(() => {
    const d = document.querySelector("[role=dialog],[role=alertdialog],[role=menu],[role=listbox]");
    return d
      ? {
          role: d.getAttribute("role"),
          name:
            d.getAttribute("aria-label") ||
            document
              .getElementById(d.getAttribute("aria-labelledby") || "")
              ?.textContent?.slice(0, 40),
          dir: getComputedStyle(d).direction,
          lang: d.closest("[lang]")?.getAttribute("lang"),
          modal: d.getAttribute("aria-modal"),
          focusIn: d.contains(document.activeElement),
          first:
            document.activeElement?.tagName +
            " «" +
            (
              document.activeElement?.getAttribute("aria-label") ||
              document.activeElement?.textContent ||
              ""
            )
              .trim()
              .slice(0, 30) +
            "»",
        }
      : null;
  });
  if (!dlg) {
    log(label, "NESSUN DIALOGO");
    return;
  }
  let escaped = 0;
  const stops = new Set();
  for (let i = 0; i < n; i++) {
    await page.keyboard.press("Tab");
    const r = await page.evaluate(() => {
      const d = document.querySelector(
        "[role=dialog],[role=alertdialog],[role=menu],[role=listbox]",
      );
      const a = document.activeElement;
      return {
        inside: !!d && d.contains(a),
        el:
          a?.tagName.toLowerCase() +
          " «" +
          (a?.getAttribute("aria-label") || a?.textContent || "").trim().slice(0, 24) +
          "»",
      };
    });
    stops.add(r.el);
    if (!r.inside) escaped++;
  }
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
  const back = await page.evaluate(
    () =>
      document.activeElement?.tagName.toLowerCase() +
      " «" +
      (
        document.activeElement?.getAttribute("aria-label") ||
        document.activeElement?.textContent ||
        ""
      )
        .trim()
        .slice(0, 30) +
      "»",
  );
  log(
    `${label}: ${JSON.stringify(dlg)} | Tab fuori dal dialogo ${escaped}/${n} | fermate ${stops.size} | dopo Esc il focus è su ${back} (atteso: ${trigger})`,
  );
}

// --- Citizen (phone) ---
{
  const ctx = await newContext(browser, "phone");
  const page = await ctx.newPage();
  // Office page: privacy sheet.
  await page.goto(`${BASE}/s/demo-milano-centro`, { waitUntil: "networkidle" });
  await trap(page, "/s informativa", async () => {
    await page
      .getByRole("link", { name: /Leggi l'informativa/ })
      .or(page.getByRole("button", { name: /Leggi l'informativa/ }))
      .first()
      .click();
    return "Leggi l'informativa";
  });
  // Need step: chip focus ring, visually.
  const token = await newCase(ctx);
  await page.goto(`${BASE}/pratica/${token}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1000);
  const chip = page.getByRole("button", { name: "Devo fare l'ISEE" });
  await chip.scrollIntoViewIfNeeded();
  const box = await chip.boundingBox();
  const clip = {
    x: Math.max(0, box.x - 8),
    y: Math.max(0, box.y - 8),
    width: box.width + 16,
    height: box.height + 16,
  };
  const before = await page.screenshot({ clip });
  await page.getByRole("button", { name: "Continua" }).focus();
  await page.keyboard.press("Tab");
  const focusedName = await page.evaluate(() => document.activeElement?.textContent?.trim());
  const after = await page.screenshot({ path: OUT + "chip-focus.png", clip });
  let diff = 0;
  for (let i = 0; i < Math.min(before.length, after.length); i++)
    if (before[i] !== after[i]) diff++;
  log(
    `/pratica chip focus: focus su «${focusedName}», byte PNG diversi ${diff} (0 = nessun segno di focus)`,
  );
  // Empty submit: is the error announced?
  await page.getByRole("button", { name: "Continua" }).click();
  await page.waitForTimeout(600);
  log(
    "/pratica invio vuoto:",
    JSON.stringify(
      await page.evaluate(() => ({
        alerts: [...document.querySelectorAll("[role=alert],[aria-live=assertive]")].map((n) =>
          n.textContent.trim().slice(0, 60),
        ),
        status: [...document.querySelectorAll("[role=status],[aria-live=polite]")].map((n) =>
          n.textContent.trim().slice(0, 60),
        ),
        invalid: [...document.querySelectorAll("[aria-invalid=true]")].map(
          (n) => n.tagName + " describedby=" + n.getAttribute("aria-describedby"),
        ),
        disabled: document.querySelector("button[disabled]")?.textContent?.trim(),
      })),
    ),
  );
  // Help sheet and language menu.
  await trap(page, "/pratica Aiuto", async () => {
    await page.getByRole("button", { name: "Aiuto" }).click();
    return "Aiuto";
  });
  await trap(
    page,
    "/pratica Lingua",
    async () => {
      await page.getByRole("button", { name: /^Lingua/ }).click();
      return "Lingua";
    },
    10,
  );
  await ctx.close();
}
// --- Arabic citizen: lang/dir on the page and in portals ---
{
  const ctx = await newContext(browser, "phone");
  const page = await ctx.newPage();
  const token = await newCase(ctx, "ar");
  await page.goto(`${BASE}/pratica/${token}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1000);
  log(
    "ar pagina:",
    JSON.stringify(
      await page.evaluate(() => ({
        lang: document.documentElement.lang,
        dir: document.documentElement.dir,
        title: document.title,
        bodyDir: getComputedStyle(document.body).direction,
      })),
    ),
  );
  const help = page.locator("header button").first();
  await trap(
    page,
    "ar primo pulsante dell'intestazione (aiuto)",
    async () => {
      await help.click();
      return "aiuto";
    },
    8,
  );
  await page.screenshot({ path: OUT + "ar-pratica.png" });
  await ctx.close();
}
// --- Site: mobile menu, live regions of peak and demo ---
{
  const ctx = await newContext(browser, "phone");
  const page = await ctx.newPage();
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await trap(
    page,
    "sito menu mobile",
    async () => {
      await page.getByRole("button", { name: /menu/i }).first().click();
      return "Menu";
    },
    14,
  );
  await ctx.close();
}
{
  const ctx = await newContext(browser, "laptop");
  const page = await ctx.newPage();
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
  await page.evaluate(() => {
    window.__live = [];
    const obs = new MutationObserver((ms) => {
      for (const m of ms) {
        const host = (m.target.nodeType === 3 ? m.target.parentElement : m.target).closest(
          "[aria-live],[role=status],output",
        );
        if (host)
          window.__live.push(
            (host.getAttribute("aria-live") || host.tagName) +
              ": " +
              host.textContent.trim().slice(0, 40),
          );
      }
    });
    obs.observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  // The demo: let it play while in view.
  const demo = page.locator('p[aria-live="polite"]').first();
  await demo.scrollIntoViewIfNeeded();
  await page.waitForTimeout(12000);
  const demoChanges = await page.evaluate(() => window.__live.splice(0));
  log(
    `demo della landing: ${demoChanges.length} mutazioni in regioni vive in 12 s senza interazione`,
    JSON.stringify([...new Set(demoChanges)].slice(0, 6)),
  );
  const slider = page.getByRole("slider").first();
  await slider.scrollIntoViewIfNeeded();
  await slider.focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(300);
  const sl = await page.evaluate(() => window.__live.splice(0));
  log(
    `cursore del picco: 5 pressioni → ${sl.length} mutazioni annunciabili`,
    JSON.stringify([...new Set(sl)].slice(0, 8)),
  );
  // Tab walk without dedupe: count stops and missing rings on the whole landing.
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    document.activeElement?.blur();
  });
  const stops = [];
  for (let i = 0; i < 80; i++) {
    await page.keyboard.press("Tab");
    stops.push(
      await page.evaluate(() => {
        const el = document.activeElement;
        const cs = getComputedStyle(el);
        return {
          el:
            el.tagName.toLowerCase() +
            "«" +
            (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 22) +
            "»",
          ring:
            (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0) ||
            cs.boxShadow !== "none",
        };
      }),
    );
  }
  log(
    "landing Tab (80):",
    stops
      .filter((s) => !s.ring)
      .map((s) => s.el)
      .slice(0, 10),
    "senza anello visibile su",
    stops.filter((s) => !s.ring).length,
  );
  await ctx.close();
}
// --- Console: palette, viewer, new case ---
{
  const ctx = await newContext(browser, "laptop");
  await apiLogin(ctx);
  const page = await ctx.newPage();
  await page.goto(`${BASE}/console`, { waitUntil: "networkidle" });
  await trap(page, "console ⌘K", async () => {
    await page.getByRole("button", { name: /Cerca/ }).focus();
    await page.keyboard.press("ControlOrMeta+k");
    return "Cerca";
  });
  await trap(page, "console Nuova pratica", async () => {
    await page.getByRole("button", { name: "Nuova pratica" }).click();
    return "Nuova pratica";
  });
  const list = await (await ctx.request.get(`${BASE}/api/cases?status=ready`)).json();
  await page.goto(`${BASE}/console/pratiche/${list.items[0].id}`, { waitUntil: "networkidle" });
  await trap(
    page,
    "fascicolo visore",
    async () => {
      await page
        .getByRole("button", { name: /^Apri Documento d’identità/ })
        .first()
        .click();
      return "Apri Documento d’identità";
    },
    30,
  );
  await ctx.close();
}
await browser.close();
