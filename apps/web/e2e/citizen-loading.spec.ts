import { expect, test, type Page } from "@playwright/test";
import { holdScripts, startCase } from "./helpers";

// The case is read with the page on the server (app/pratica/[token]/page.tsx, perf audit P1):
// the first step is in the HTML and the browser does not read the case again on opening.
function caseReads(page: Page, token?: () => string) {
  const reads: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (request.method() === "GET" && /^\/api\/c\/[^/]+$/.test(path)) reads.push(path);
  });
  return () => (token ? reads.filter((path) => path === `/api/c/${token()}`) : reads);
}

test("the first step arrives with the HTML, before any script", async ({ page }) => {
  const token = await startCase(page);
  const reads = caseReads(page);
  const release = await holdScripts(page);
  await page.goto(`/pratica/${token}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Cosa devi fare?" })).toBeVisible();
  await expect(page.locator(`link[rel="preload"][href="/api/c/${token}"]`)).toHaveCount(0);
  // Readable, but inert until React runs: a word typed now would be wiped by hydration.
  expect(await page.locator("main").evaluate((main) => main.closest("[inert]") !== null)).toBe(
    true,
  );
  release();
  await expect(page.locator("[inert]")).toHaveCount(0);
  await expect(page.getByLabel("Cosa devi fare?")).toBeEditable();
  await page.waitForTimeout(2_000);
  expect(reads()).toEqual([]);
});

test("a case in another language arrives in it: strings, direction and tab title", async ({
  page,
}) => {
  const token = await startCase(page, undefined, "ar");
  const release = await holdScripts(page);
  await page.goto(`/pratica/${token}`, { waitUntil: "domcontentloaded" });
  const root = page.locator("main#contenuto").locator("..");
  await expect(root).toHaveAttribute("lang", "ar");
  await expect(root).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("heading", { name: "ماذا تحتاج أن تفعل؟" })).toBeVisible();
  await expect(page).toHaveTitle("طلبك · Avanti");
  release();
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");
  await expect(page.getByRole("heading", { name: "ماذا تحتاج أن تفعل؟" })).toBeVisible();
});

test("starting from the office QR does not read the new case again in the browser", async ({
  page,
}) => {
  const reads = caseReads(page, () => page.url().split("/pratica/")[1]!);
  await page.goto("/s/demo-milano-centro");
  await page.getByLabel(/Ho letto l[’']informativa e voglio iniziare/).check();
  await page.getByRole("button", { name: "Inizia" }).click();
  await page.waitForURL(/\/pratica\//);
  await expect(page.getByLabel("Cosa devi fare?")).toBeVisible();
  await page.waitForTimeout(2_000);
  expect(reads()).toEqual([]);
});

test("a case the browser cannot reach still opens: the server already read it", async ({
  page,
}) => {
  const token = await startCase(page);
  await page.route(new RegExp(`/api/c/${token}$`), (route) => route.abort("internetdisconnected"));
  await page.goto(`/pratica/${token}`);
  await expect(page.getByLabel("Cosa devi fare?")).toBeVisible();
  await expect(page.getByRole("button", { name: "Riprova" })).toHaveCount(0);
});

test("if the scripts never arrive, the page says so and offers a reload", async ({ page }) => {
  const token = await startCase(page);
  const release = await holdScripts(page);
  await page.goto(`/pratica/${token}`, { waitUntil: "domcontentloaded" });
  const notice = page.locator(".cz-stalled");
  // Hidden by CSS for the first 12 s, so a page that hydrates in time never shows it.
  await expect(notice).toBeHidden();
  await expect(notice).toHaveCSS("animation-delay", "12s");
  await expect(notice).toBeVisible({ timeout: 20_000 });
  await expect(notice.getByRole("link", { name: "Ricarica" })).toBeVisible();
  release();
  await expect(notice).toHaveCount(0);
});

test("without JavaScript the reload notice shows at once", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, locale: "it-IT" });
  const page = await context.newPage();
  const token = await startCase(page);
  await page.goto(`/pratica/${token}`);
  await expect(page.getByRole("heading", { name: "Cosa devi fare?" })).toBeVisible();
  await expect(page.locator(".cz-stalled")).toBeVisible({ timeout: 2_000 });
  await context.close();
});

test("the QR page arrives in the phone's language", async ({ browser }) => {
  const context = await browser.newContext({ locale: "uk-UA" });
  const page = await context.newPage();
  const release = await holdScripts(page);
  await page.goto("/s/demo-milano-centro", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Підготуймо разом Вашу заяву" })).toBeVisible();
  await expect(page).toHaveTitle("Підготуйте Вашу заяву · Avanti");
  release();
  await expect(page.locator("html")).toHaveAttribute("lang", "uk");
  // Another language: its strings come in their own chunk, without a flash of Italian.
  const italian = page.getByRole("heading", { name: "Prepariamo insieme la tua pratica" });
  await page.getByText("English", { exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Let's prepare your application together" }),
  ).toBeVisible();
  await expect(italian).toHaveCount(0);
  await context.close();
});

/**
 * The page as it comes when the server could not read the case (`loadCase` gave null): the
 * client navigation's RSC payload with `initial: null` in the props of the citizen app. Only the
 * server's read can fail that way, and no test can make it fail: the payload is rewritten
 * instead. A row that cannot be found fails the test rather than letting it pass unexercised.
 */
async function serverReadFails(page: Page) {
  let rewritten = 0;
  await page.route(/\/pratica\/[^/?]+(?:\?|$)/, async (route) => {
    if (route.request().headers()["rsc"] !== "1") return route.fallback();
    const response = await route.fetch();
    const rows = (await response.text()).split("\n").map((row) => {
      const match = /^([0-9a-f]+):(\[.*)$/.exec(row);
      if (!match || !row.includes('"initial":{')) return row;
      const model = JSON.parse(match[2]!) as unknown;
      const visit = (node: unknown): void => {
        if (!node || typeof node !== "object") return;
        if (!Array.isArray(node) && "initial" in node && "token" in node) {
          (node as { initial: unknown }).initial = null;
          rewritten += 1;
        }
        for (const child of Object.values(node)) visit(child);
      };
      visit(model);
      return `${match[1]}:${JSON.stringify(model)}`;
    });
    await route.fulfill({ response, body: rows.join("\n") });
  });
  return () => rewritten;
}

test("trying again after a failed first load shows that it is loading, then the case", async ({
  page,
}) => {
  const rewritten = await serverReadFails(page);
  // The browser's read fails too until the error screen shows: it is tried twice before that.
  let offline = true;
  let reads = 0;
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/api\/c\/[^/]+$/, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    reads += 1;
    if (offline) return route.abort("internetdisconnected");
    await held;
    await route.fallback();
  });
  await page.goto("/s/demo-milano-centro");
  await page.getByLabel(/Ho letto l[’']informativa e voglio iniziare/).check();
  await page.getByRole("button", { name: "Inizia" }).click();
  await page.waitForURL(/\/pratica\//);
  const retry = page.getByRole("button", { name: "Riprova" });
  await expect(retry).toBeVisible();
  expect(rewritten(), "citizen app props found in the RSC payload").toBeGreaterThan(0);
  // Two in production; React runs the effect twice in development.
  expect(reads).toBeGreaterThanOrEqual(2);
  await expect(page.getByText("Connessione assente. Controlla la rete e riprova.")).toBeVisible();

  const failed = reads;
  offline = false;
  await retry.click();
  await expect(retry).toBeHidden();
  await expect(page.getByRole("status").filter({ hasText: "Caricamento…" })).toBeAttached();
  release();
  await expect(page.getByLabel("Cosa devi fare?")).toBeVisible();
  expect(reads).toBe(failed + 1);
});
