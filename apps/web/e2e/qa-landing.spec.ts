import { expect, test } from "@playwright/test";

/*
 * Bug riprodotti nella caccia di dicembre 2026 (docs/qa/bug-hunt-2026-12.md). Ogni test descrive
 * il comportamento atteso e oggi fallisce: è marcato `test.fixme` perché la suite resti verde.
 */

// QA-14: le sezioni non ancora scorse restano a opacità 0 anche in stampa.
test.fixme("stampando /privacy senza scorrere si vedono tutte le sezioni", async ({ page }) => {
  await page.goto("/privacy");
  // La rivelazione parte dopo l'idratazione e aggiunge lo stile nascosto.
  await expect(page.locator("style#site-reveal")).toBeAttached();
  const hidden = () =>
    page
      .locator("[data-reveal]")
      .evaluateAll((nodes) => nodes.filter((n) => getComputedStyle(n).opacity === "0").length);
  // A schermo le sezioni sotto la piega sono nascoste in attesa dello scorrimento: è voluto…
  await expect.poll(hidden).toBeGreaterThan(0);
  // …ma la stampa non scorre: lì devono vedersi tutte.
  await page.emulateMedia({ media: "print" });
  expect(await hidden()).toBe(0);
});

test.describe("senza JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  // QA-13: il fascicolo d'esempio nell'apertura resta a barre grigie: i valori partono a
  // opacità 0 e li mostra solo un timer avviato da React.
  test.fixme("il fascicolo d'esempio dell'apertura mostra i suoi valori", async ({ page }) => {
    await page.goto("/");
    const value = page.getByText("ISEE ordinario 2027").first();
    await expect(value).toBeAttached();
    await expect.poll(() => value.evaluate((n) => getComputedStyle(n).opacity)).not.toBe("0");
  });
});
