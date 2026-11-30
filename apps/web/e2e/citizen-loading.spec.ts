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
  await page.getByLabel("Ho letto l'informativa e voglio iniziare").check();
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
