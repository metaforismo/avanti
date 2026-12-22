import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Cookie, type Page } from "@playwright/test";
import { animationsSettled, logIn, openCase, origin } from "./helpers";

// Demo credentials created by `pnpm db:seed` (see README); never valid outside local demo data.
const DEMO = { email: "operatore@demo.avanti.local", password: "DemoAvanti2027!" };

// The seed's ready case, and fictitious codes for its two people (born 1985 and 1960).
const CASE = "demo-case-9";
const APPLICANT = "SMPPSN85A01F205L";
const MOTHER = "SMPMDR60M50L219K";

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

const deck = (page: Page) => page.getByRole("group", { name: /^Quadro / });
const clipboard = (page: Page) => page.evaluate(() => navigator.clipboard.readText());

async function openWorkbench(page: Page, search = "") {
  await page.goto(`/console/pratiche/${CASE}/compila${search}`);
  await expect(page.getByRole("heading", { level: 1, name: /Compila la DSU/ })).toBeVisible();
}

/** The seed is shared with the other specs: leave no fiscal code behind. */
async function clearTaxCodes(page: Page) {
  const url = `/api/cases/${CASE}`;
  let dossier = await (await page.request.get(url)).json();
  for (const member of dossier.household) {
    if (!member.taxCode) continue;
    const response = await page.request.patch(`${url}/members/${member.id}`, {
      headers: origin(),
      data: { taxCode: null, expectedUpdatedAt: dossier.updatedAt },
    });
    expect(response.ok(), await response.text()).toBeTruthy();
    dossier = await response.json();
  }
}

// One sign-in for the file: the demo account shares its minute's quota with the other specs.
let session: Cookie[] = [];
test.beforeAll(async ({ browser }, { project }) => {
  test.setTimeout(150_000);
  const context = await browser.newContext({ baseURL: project.use.baseURL });
  const page = await context.newPage();
  await logIn(page, DEMO);
  await expect(page.getByRole("heading", { name: "Pratiche" })).toBeVisible({ timeout: 60_000 });
  session = await context.cookies();
  await context.close();
});
test.beforeEach(({ context }) => context.addCookies(session));

test("from the dossier, one key opens the workbench and one key copies field after field", async ({
  page,
}) => {
  await openCase(page, CASE);
  const summary = page.getByRole("region", { name: "Prospetto DSU" });
  await expect(summary.getByRole("link", { name: /Casa di abitazione.*5 mancano/ })).toBeVisible();
  await page.keyboard.press("c");
  await expect(page).toHaveURL(new RegExp(`/${CASE}/compila$`));

  await expect(deck(page)).toContainText("Cognome");
  await page.keyboard.press("Enter");
  expect(await clipboard(page)).toBe("Esempio 9");
  await expect(
    page.getByRole("status").filter({ hasText: "Negli appunti: Cognome" }),
  ).toBeVisible();
  await expect(deck(page)).toContainText("Nome");
  await page.keyboard.press("Enter");
  expect(await clipboard(page)).toBe("Persona");

  // The marks survive a reload, and the walk starts where it stopped.
  await page.reload();
  await expect(page.locator('[data-done="true"]')).toHaveCount(2);
  await expect(deck(page)).toContainText("Codice fiscale");
  // Field ids only: nothing of the person on this computer.
  const stored = await page.evaluate(() => localStorage.getItem("avanti:dsu-progress"));
  expect(stored).toContain("cognome");
  expect(stored).not.toMatch(/Esempio|Persona|example/);

  await page.getByRole("link", { name: "Torna al fascicolo" }).first().click();
  await expect(summary.getByText(/^2 di \d+ campi fatti/)).toBeVisible();
  await expect(summary.getByRole("link", { name: "Riprendi" })).toBeVisible();
});

test("the fiscal code typed once fills birth date, place and sex, and is copied as it is saved", async ({
  page,
}) => {
  await openWorkbench(page);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  const field = page.getByRole("textbox", { name: "Codice fiscale di Persona Esempio 9" });
  await expect(field).toBeFocused();
  // The card to read it from is beside it.
  await expect(page.locator('iframe[title="Codice fiscale / tessera sanitaria"]')).toBeVisible();

  // A wrong last character never leaves the browser.
  const patches: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "PATCH" && /\/members\//.test(request.url())) patches.push("x");
  });
  await field.fill(APPLICANT.slice(0, 15) + "A");
  await page.keyboard.press("Enter");
  await expect(
    page.getByText("Il codice fiscale non torna: controlla l'ultima lettera."),
  ).toBeVisible();
  expect(patches).toHaveLength(0);

  // Typed in lowercase with a space, as from a card held in the other hand.
  await field.fill(`${APPLICANT.slice(0, 8).toLowerCase()} ${APPLICANT.slice(8)}`);
  await page.keyboard.press("Enter");
  await expect(deck(page)).toContainText("Data di nascita");
  expect(await clipboard(page)).toBe(APPLICANT);
  await expect(deck(page)).toContainText("01/01/1985");
  await expect(deck(page)).toContainText("Ricavato dal codice fiscale");
  await page.keyboard.press("Enter");
  await expect(deck(page)).toContainText("MILANO (MI)");
  await page.keyboard.press("Enter");
  // The model asks for the comune alone.
  expect(await clipboard(page)).toBe("MILANO");
  await page.keyboard.press("Enter");
  expect(await clipboard(page)).toBe("M");

  // A code that is not this person's: it says so and waits, not copied nor marked.
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.getByRole("textbox", { name: "Codice fiscale di Madre Esempio 9" }).fill(APPLICANT);
  await page.keyboard.press("Enter");
  await expect(deck(page)).toContainText(/anno di nascita|non corrispondono/i);
  await expect(deck(page)).toContainText("Codice fiscale");

  // Corrected from here: her birth data follows, and it is copied.
  await page.getByRole("button", { name: "Modifica" }).click();
  await page.getByRole("textbox", { name: "Codice fiscale di Madre Esempio 9" }).fill(MOTHER);
  await page.keyboard.press("Enter");
  await expect(deck(page)).toContainText("10/08/1960");
  expect(await clipboard(page)).toBe(MOTHER);

  // Emptied, it is taken away: the field asks for it again and nothing is copied.
  await page.keyboard.press("ArrowUp");
  await page.getByRole("button", { name: "Modifica" }).click();
  await page.getByRole("textbox", { name: "Codice fiscale di Madre Esempio 9" }).fill("");
  await page.keyboard.press("Enter");
  await expect(
    page.locator('[data-field][aria-current="true"]').filter({ hasText: "Nel documento" }),
  ).toBeVisible();
  expect(await clipboard(page)).toBe(MOTHER);

  await clearTaxCodes(page);
});

test("the fields can stay in front of the CAF's software, in a window of their own", async ({
  page,
  context,
}) => {
  await openWorkbench(page);
  const opened = context.waitForEvent("page");
  await page.getByRole("button", { name: "Tieni in primo piano" }).click();
  const front = await opened;
  await expect(deck(front)).toContainText("Cognome");
  await expect(deck(page)).toHaveCount(0);
  await front.bringToFront();
  await front.keyboard.press("Enter");
  await expect(deck(front)).toContainText("Nome");
  expect(await clipboard(front)).toBe("Esempio 9");
  // Closed, the fields are back where they were, with the same marks.
  await front.close();
  await expect(deck(page)).toContainText("Nome");
  await expect(page.locator('[data-done="true"]')).toHaveCount(1);
});

test("missing fields are passed over but said, and never look done", async ({ page }) => {
  await openWorkbench(page, "?quadro=B");
  // Quadro B has one box to tick and five fields missing: the box is marked, not copied.
  await page.evaluate(() => navigator.clipboard.writeText("prima"));
  await expect(deck(page)).toContainText("Casa di abitazione");
  await page.keyboard.press("Enter");
  expect(await clipboard(page)).toBe("prima");

  await page.getByRole("button", { name: /^Da completare/ }).click();
  const missing = page.locator('[data-state="missing"]');
  await expect(missing).toHaveCount(28);
  await expect(page.locator('[data-state="missing"][data-done]')).toHaveCount(0);
  await missing.first().click();
  await expect(deck(page)).toContainText("Via");
  await page.keyboard.press("Enter");
  await expect(deck(page)).toContainText("Numero civico");
  await expect(page.locator('[data-state="missing"][data-done]')).toHaveCount(0);
});

test("a field shows its document, and a document its fields", async ({ page }) => {
  await openWorkbench(page, "?quadro=FC2");
  await page.getByRole("button", { name: /Saldo al 31 dicembre/ }).click();
  const documents = page.getByRole("region", { name: "Documento" });
  const active = documents.locator('button[aria-pressed="true"]');
  await expect(active).toContainText(/Attestazione della banca/);
  await expect(documents.locator("iframe:visible")).toHaveAttribute("src", /^blob:.*#page=1/);

  await documents
    .getByRole("button", { name: /Carta d.identità|Documento d.identità/ })
    .first()
    .click();
  await expect(page.getByText(/^Campi di /)).toBeVisible();
  const labels = page.locator("[data-field]");
  await expect(labels.filter({ hasText: "Cittadinanza" })).toHaveCount(1);
  await expect(labels.filter({ hasText: "Saldo" })).toHaveCount(0);
  await page.getByRole("button", { name: "Mostra tutti i campi" }).click();
  await expect(page.getByText(/^Campi di /)).toHaveCount(0);
});

test("a refused clipboard marks nothing and stays on the field", async ({ page }) => {
  await openWorkbench(page);
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error("refused"));
  });
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: "Copia non riuscita" })).toBeVisible();
  await expect(deck(page)).toContainText("Cognome");
  await expect(page.locator('[data-done="true"]')).toHaveCount(0);
});

test("the whole case takes one key per field and no scrolling", async ({ page }) => {
  await openWorkbench(page);
  const total = Number(
    /di (\d+)/.exec(await page.locator("header p", { hasText: /campi fatti/ }).innerText())![1],
  );
  for (let i = 0; i < total; i++) {
    // The fiscal code too: left empty, it was typed straight into the software from the card.
    await page.keyboard.press("Enter");
    // What the key acts on is always on screen.
    const current = page.locator('[aria-current="true"][data-field]');
    if (await current.count()) await expect(current).toBeInViewport();
  }
  await expect(page.getByText("Hai finito quello che c’era")).toBeVisible();
  await expect(page.getByText("Restano 28 campi da completare.")).toBeVisible();
});

for (const width of [480, 320]) {
  test(`beside another window at ${width} px it works without scrolling sideways`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await openCase(page, CASE);
    const summary = page.getByRole("region", { name: "Prospetto DSU" });
    // What is missing is the point of the summary: never pushed out by a long title.
    const state = await summary.getByText("5 mancano").boundingBox();
    expect(state!.x + state!.width).toBeLessThanOrEqual(width - 16);
    await openWorkbench(page);
    const overflow = () =>
      page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(await overflow()).toBeLessThanOrEqual(0);
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    // A field to read brings up its document by itself; D goes back to the list.
    await expect(page.locator("iframe:visible")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.locator("input").evaluate((input) => (input as HTMLElement).blur());
    await page.keyboard.press("d");
    await expect(page.locator("[data-field]").first()).toBeVisible();
    expect(await overflow()).toBeLessThanOrEqual(0);
  });
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`the workbench is accessible (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await openWorkbench(page);
    for (const view of ["Tutti", "Da completare"]) {
      await page.getByRole("button", { name: new RegExp(`^${view}`) }).click();
      await animationsSettled(page);
      const { violations } = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze();
      const found = violations.map((v) => `${view} ${v.id}: ${v.nodes.length} × ${v.help}`);
      expect(found, found.join("\n")).toEqual([]);
    }
  });
}
