import { expect, test } from "@playwright/test";
import { apiLogIn, logIn, openCase, origin, submittedCase } from "./helpers";

/*
 * Bug riprodotti nella caccia di dicembre 2026 (docs/qa/bug-hunt-2026-12.md). Ogni test descrive
 * il comportamento atteso e oggi fallisce: è marcato `test.fixme` perché la suite resti verde.
 */

// Demo credentials created by `pnpm db:seed`; never valid outside local demo data.
const DEMO = { email: "operatore@demo.avanti.local", password: "DemoAvanti2027!" };
const ADMIN = { email: "admin@demo.avanti.local", password: DEMO.password };

// QA-04: il form dei parametri invia tutti i campi, anche quelli non toccati. Due schede (o due
// amministratori) si sovrascrivono; peggio, un modulo aperto prima della sospensione
// automatica di «quasi pronta» la riattiva al salvataggio di un campo qualsiasi.
test("salvare un parametro non annulla quello salvato da un'altra scheda", async ({
  page,
  context,
}) => {
  await logIn(page, ADMIN);
  await page.goto("/console/impostazioni");
  const other = await context.newPage();
  await other.goto("/console/impostazioni");
  const links = (p: typeof page) =>
    p.getByRole("textbox", { name: "Validità dei link per i cittadini" });
  await expect(links(page)).toBeVisible();
  await expect(links(other)).toBeVisible();
  const before = (await (await page.request.get("/api/settings")).json()) as {
    linkDays: number;
    retentionDays: number;
  };
  try {
    const first = page.waitForResponse(
      (r) => r.url().endsWith("/api/settings") && r.request().method() === "PATCH",
    );
    await links(page).fill(String(before.linkDays === 30 ? 31 : 30));
    await page.getByRole("button", { name: /^Salva/ }).click();
    await first;
    const second = other.waitForResponse(
      (r) => r.url().endsWith("/api/settings") && r.request().method() === "PATCH",
    );
    await other
      .getByRole("textbox", { name: "Conservazione dei fascicoli" })
      .fill(String(before.retentionDays + 1));
    await other.getByRole("button", { name: /^Salva/ }).click();
    await second;
    const after = (await (await page.request.get("/api/settings")).json()) as { linkDays: number };
    expect(after.linkDays).toBe(before.linkDays === 30 ? 31 : 30);
  } finally {
    await page.request.patch("/api/settings", {
      headers: origin(),
      data: { linkDays: before.linkDays, retentionDays: before.retentionDays },
    });
  }
});

// QA-04, seconda metà: se l'altra scheda cambia lo stesso campo, niente sovrascrittura in
// silenzio. Nulla viene salvato, l'avviso dice il valore attuale, un secondo «Salva» è una scelta.
test("lo stesso parametro cambiato in un'altra scheda dà un avviso, non una sovrascrittura", async ({
  page,
  context,
}) => {
  await logIn(page, ADMIN);
  await page.goto("/console/impostazioni");
  const other = await context.newPage();
  await other.goto("/console/impostazioni");
  const links = (p: typeof page) =>
    p.getByRole("textbox", { name: "Validità dei link per i cittadini" });
  await expect(links(other)).toBeVisible();
  const before = (await (await page.request.get("/api/settings")).json()) as { linkDays: number };
  const theirs = before.linkDays === 30 ? 31 : 30;
  try {
    await links(page).fill(String(theirs));
    const first = page.waitForResponse(
      (r) => r.url().endsWith("/api/settings") && r.request().method() === "PATCH",
    );
    await page.getByRole("button", { name: /^Salva/ }).click();
    await first;
    await links(other).fill("45");
    const refused = other.waitForResponse(
      (r) => r.url().endsWith("/api/settings") && r.request().method() === "PATCH",
    );
    await other.getByRole("button", { name: /^Salva/ }).click();
    expect((await refused).status()).toBe(409);
    const notice = other.getByRole("alert").filter({ hasText: "Nessuna modifica salvata" });
    await expect(notice).toContainText(`ora ${theirs} giorni`);
    await expect(other.locator(":focus")).toContainText("Nessuna modifica salvata");
    let stored = (await (await page.request.get("/api/settings")).json()) as { linkDays: number };
    expect(stored.linkDays).toBe(theirs);
    // The edit is still on screen; saving again is now a deliberate choice.
    await expect(links(other)).toHaveValue("45");
    const second = other.waitForResponse(
      (r) => r.url().endsWith("/api/settings") && r.request().method() === "PATCH",
    );
    await other.getByRole("button", { name: /^Salva/ }).click();
    expect((await second).status()).toBe(200);
    stored = (await (await page.request.get("/api/settings")).json()) as { linkDays: number };
    expect(stored.linkDays).toBe(45);
  } finally {
    await page.request.patch("/api/settings", {
      headers: origin(),
      data: { linkDays: before.linkDays },
    });
  }
});

// QA-07: «Segna comunque come pronta» non può mai riuscire con documenti obbligatori mancanti
// (il server rifiuta) e il 409 viene spiegato come modifica di un collega.
test.fixme("«Segna comunque come pronta» non promette un'azione impossibile", async ({ page }) => {
  const { id } = await submittedCase(page, { firstName: "Pronta", lastName: "Comunque" });
  await logIn(page, DEMO);
  await openCase(page, id);
  await page.getByRole("button", { name: "Segna come pronta" }).click();
  const dialog = page.getByRole("dialog");
  const anyway = dialog.getByRole("button", { name: "Segna comunque come pronta" });
  if (await anyway.isVisible()) {
    await anyway.click();
    await expect(page.getByText("Pronta", { exact: true }).first()).toBeVisible();
  }
  await expect(page.getByText(/La pratica è cambiata nel frattempo/)).toHaveCount(0);
});

// QA-12: la ricerca trova «Nome Cognome» ma non «Cognome Nome», come spesso la si scrive.
test.fixme("la ricerca trova una pratica anche scrivendo cognome e nome", async ({
  page,
  playwright,
}) => {
  const { reference } = await submittedCase(page, {
    firstName: "Ermenegildo",
    lastName: "Zappacosta",
  });
  const api = await playwright.request.newContext({ baseURL: test.info().project.use.baseURL });
  await apiLogIn(api, DEMO);
  const found = (await (
    await api.get(
      `/api/cases?status=submitted&limit=50&q=${encodeURIComponent("Zappacosta Ermenegildo")}`,
    )
  ).json()) as { items: { reference: string }[] };
  expect(found.items.map((item) => item.reference)).toContain(reference);
  await api.dispose();
});
