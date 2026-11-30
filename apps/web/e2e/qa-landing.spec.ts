import { expect, test } from "@playwright/test";

/*
 * Bug riprodotti nella caccia di dicembre 2026 (docs/qa/bug-hunt-2026-12.md), ora corretti: ogni
 * test descrive il comportamento atteso.
 */

// QA-06 (sito): un indirizzo che il browser accetta e il contratto rifiuta è segnalato sul campo,
// prima che la richiesta parta.
test("un'email che il server rifiuterebbe è segnalata sul suo campo", async ({ page }) => {
  let sent = false;
  await page.route(/\/api\/leads$/, (route) => {
    sent = true;
    return route.fulfill({ status: 201, json: { ok: true } });
  });
  await page.goto("/");
  await page.locator("#pilota").scrollIntoViewIfNeeded();
  await page.getByLabel("Nome e cognome").fill("Prova Pilota");
  await page.getByLabel("CAF o patronato").fill("CAF di prova");
  const email = page.getByLabel("Email di lavoro");
  await email.fill("ali@caf.it.");
  await page.getByLabel(/Acconsento a essere ricontattato/).check();
  await page.getByRole("button", { name: "Parliamo del pilota" }).click();
  await expect(email).toHaveAttribute("aria-invalid", "true");
  await expect(email).toBeFocused();
  await expect(page.getByText("Controllate l’indirizzo email")).toBeVisible();
  await expect(page.getByText("Controlla i dati inseriti.")).toHaveCount(0);
  expect(sent).toBe(false);
  // The fields stop where the contract stops.
  await expect(page.getByLabel(/^Telefono/)).toHaveAttribute("maxlength", "30");
  await expect(page.getByLabel("Nome e cognome")).toHaveAttribute("maxlength", "120");
});

// QA-14: le sezioni non ancora scorse restano a opacità 0 anche in stampa.
test("stampando /privacy senza scorrere si vedono tutte le sezioni", async ({ page }) => {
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
  test("il fascicolo d'esempio dell'apertura mostra i suoi valori", async ({ page }) => {
    await page.goto("/");
    const value = page.getByText("ISEE ordinario 2027").first();
    await expect(value).toBeAttached();
    await expect.poll(() => value.evaluate((n) => getComputedStyle(n).opacity)).not.toBe("0");
  });

  // Senza JavaScript il modulo del pilota è un form normale: risponde con una pagina, e un campo
  // sbagliato è nominato senza che nulla di scritto finisca nell'indirizzo.
  test("il modulo del pilota risponde anche senza JavaScript", async ({ page }) => {
    await page.goto("/");
    await page.locator("#pilota").scrollIntoViewIfNeeded();
    await page.getByLabel("Nome e cognome").fill("Prova Pilota");
    await page.getByLabel("CAF o patronato").fill("CAF di prova");
    await page.getByLabel("Email di lavoro").fill("ali@caf.it.");
    // From the keyboard: with scripts off, Playwright's stability check never settles on the
    // emulated phone (it waits on animation frames), though nothing moves.
    await page.getByLabel(/Acconsento a essere ricontattato/).press("Space");
    await page.getByRole("button", { name: "Parliamo del pilota" }).press("Enter");
    await expect(page).toHaveURL(/\/pilota\?esito=controlla&campo=email$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Manca poco");
    await expect(page.getByText(/Email di lavoro: Controllate l’indirizzo email/)).toBeVisible();
    expect(page.url()).not.toContain("caf.it");
  });
});
