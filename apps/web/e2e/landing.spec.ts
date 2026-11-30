import { expect, test } from "@playwright/test";
import { holdScripts } from "./helpers";

test("landing explains the product and validates the pilot form", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveAccessibleName(
    "Il fascicolo arriva pronto.",
  );

  await page.locator("#pilota").scrollIntoViewIfNeeded();
  await page.getByRole("button", { name: "Parliamo del pilota" }).click();
  await expect(page.getByText("Scrivete nome e cognome.")).toBeVisible();
  await expect(page.getByText("Serve il consenso per potervi ricontattare.")).toBeVisible();
});

// S1 (docs/design/audit-2026-12.md): after a jump from the menu the bar takes the colour of the
// section that starts right under it, not of the one it scrolled past.
test("the header takes the tone of the section each menu link leads to", async ({ page }) => {
  await page.goto("/");
  const header = page.getByRole("banner");
  const expected = [
    ["come-funziona", "paper"],
    ["operatori", "dark"],
    ["dati", "paper"],
    ["pilota", "paper"],
  ] as const;
  for (const [id, tone] of expected) {
    const toggle = page.getByRole("button", { name: "Apri menu" });
    if (await toggle.isVisible()) {
      await toggle.click();
      await page.locator(`#mobile-nav nav a[href="/#${id}"]`).click();
    } else {
      await header.getByRole("navigation").locator(`a[href="/#${id}"]`).click();
    }
    // The jump is smooth: wait until the section rests right under the bar.
    const section = page.locator(`#${id}`);
    await expect
      .poll(async () => {
        const [top, bar] = await Promise.all([
          section.evaluate((node) => Math.round(node.getBoundingClientRect().top)),
          header.evaluate((node) => Math.round(node.getBoundingClientRect().bottom)),
        ]);
        return Math.abs(top - bar);
      })
      .toBeLessThanOrEqual(1);
    await expect(header, `tone over #${id}`).toHaveAttribute("data-tone", tone);
  }
});

test("an error in the folded pilot details unfolds them and takes focus", async ({ page }) => {
  await page.goto("/");
  await page.locator("#pilota").scrollIntoViewIfNeeded();
  await page.getByText("Aggiungi qualche dettaglio").click();
  await page.getByLabel("Quanti sportelli?").fill("0");
  // Folded again: the error must still be seen and reached.
  await page.getByText("Aggiungi qualche dettaglio").click();
  await page.getByRole("button", { name: "Parliamo del pilota" }).click();
  await expect(page.getByLabel("Nome e cognome")).toBeFocused();
  await expect(page.getByText("Indicate un numero di sportelli tra 1 e 5000.")).toBeVisible();
});

test("a pilot request sent before the page is interactive arrives, its fields never in the URL", async ({
  page,
}) => {
  // Answered here: the test is about the form, not about storing a lead and emailing the team.
  await page.route(/\/api\/leads$/, (route) => route.fulfill({ status: 201, json: { ok: true } }));
  const release = await holdScripts(page);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByLabel("Nome e cognome").fill("Prova Pilota");
  await page.getByLabel("CAF o patronato").fill("CAF di prova");
  await page.getByLabel("Email di lavoro").fill("pilota@example.invalid");
  await page.getByLabel(/Acconsento a essere ricontattato/).check();
  await page.getByRole("button", { name: "Parliamo del pilota" }).click();

  const sent = page.waitForRequest((r) => r.url().endsWith("/api/leads"), { timeout: 30_000 });
  release();
  expect((await sent).postDataJSON()).toMatchObject({
    name: "Prova Pilota",
    organization: "CAF di prova",
    email: "pilota@example.invalid",
  });
  await expect(page.getByRole("heading", { name: "Richiesta ricevuta" })).toBeVisible();
  expect(page.url()).not.toContain("example.invalid");
});
