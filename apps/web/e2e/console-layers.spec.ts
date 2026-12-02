import { expect, test } from "@playwright/test";
import { logIn, openCase, submittedCase } from "./helpers";

// Demo credentials created by `pnpm db:seed`; never valid outside local demo data.
const OPERATOR = { email: "operatore@demo.avanti.local", password: "DemoAvanti2027!" };

const unique = (label: string) => `${label}${Date.now().toString(36)}`;

test("on a phone the console menu covers the dossier's action bar and the page under it", async ({
  page,
}) => {
  const { id } = await submittedCase(page, { firstName: "Menu", lastName: unique("Strati") });
  await page.setViewportSize({ width: 390, height: 844 });
  await logIn(page, OPERATOR);
  await openCase(page, id);
  const dock = page.getByRole("toolbar", { name: "Azioni sulla pratica" });
  await expect(dock).toBeVisible();
  const box = (await dock.boundingBox())!;

  await page.getByRole("button", { name: "Apri menu" }).click();
  await expect(page.getByRole("navigation", { name: "Console" })).toBeVisible();
  // Where the bar was, a tap lands on the menu; the page behind takes no input at all.
  const hit = await page.evaluate(
    ({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest("#console-menu")),
    { x: box.x + box.width / 2, y: box.y + box.height / 2 },
  );
  expect(hit).toBe(true);
  await expect(page.locator("main#contenuto")).toHaveAttribute("inert", "");
  await page.keyboard.press("Escape");
  await expect(page.locator("main#contenuto")).not.toHaveAttribute("inert");
  await expect(dock.getByRole("button", { name: "Chiedi integrazione" })).toBeVisible();
});

test("the queue does not move when its data arrives", async ({ page }) => {
  await logIn(page, OPERATOR);
  // Hold the lists longer than the shell waits for them (1.5 s): the header, the ticket and the
  // tabs are drawn without them first. Open erasure requests (another spec files some) then add
  // a notice on arrival by design: news, not a jump; they are left out of this measure.
  await page.route(/\/api\/cases\?/, async (route) => {
    const response = await route.fetch();
    const json = { ...(await response.json()), erasureRequests: 0 };
    await new Promise((resolve) => setTimeout(resolve, 2500));
    await route.fulfill({ response, json });
  });
  await page.goto("/console");
  const tabs = page.getByRole("group", { name: "Stato" });
  await expect(tabs).toBeVisible();
  const before = (await tabs.boundingBox())!;
  await expect(page.locator('a[href^="/console/pratiche/"]').first()).toBeVisible();
  const after = (await tabs.boundingBox())!;
  expect(Math.abs(after.y - before.y)).toBeLessThan(1);

  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await page.reload();
    await expect(tabs).toBeVisible();
    const loading = (await tabs.boundingBox())!;
    await expect(page.locator('a[href^="/console/pratiche/"]').first()).toBeVisible();
    // The status counts and the lead line arrive with the data: the room was kept for them.
    const loaded = (await tabs.boundingBox())!;
    expect(Math.abs(loaded.y - loading.y), `${width}px`).toBeLessThan(1);
    if (width === 1280) expect(loaded.height, "one row of tabs at 1280px").toBeLessThan(48);
  }
});

test("closing a dialog gives the keyboard back to the control that opened it", async ({ page }) => {
  const { id } = await submittedCase(
    page,
    { firstName: "Fuoco", lastName: unique("Ritorno") },
    { fileNames: ["ESEMPIO-identity.png", "ESEMPIO-tax_code.png"] },
  );
  await logIn(page, OPERATOR);
  await page.goto("/console");

  // ⌘K from the sidebar's search, Esc: back on it.
  const search = page.getByRole("button", { name: /^Cerca/ }).first();
  await search.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("combobox", { name: "Cerca pratiche e pagine" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(search).toBeFocused();

  // «Nuova pratica».
  const create = page.getByRole("button", { name: "Nuova pratica" }).first();
  await create.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(create).toBeFocused();

  // The document viewer, opened from a file in the dossier.
  await openCase(page, id);
  const chip = page
    .locator("#checklist-section li button")
    .filter({ hasText: /identit/i })
    .first();
  await chip.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(chip).toBeFocused();
});

test("what Avanti read is highlighted until an operator confirms it", async ({ page }) => {
  const { id } = await submittedCase(
    page,
    { firstName: "Giallo", lastName: unique("Evidenziatore") },
    { fileNames: ["ESEMPIO-identity.png", "ESEMPIO-tax_code.png"] },
  );
  await logIn(page, OPERATOR);
  // The count is checked against the dossier itself: documents whose type Avanti recognised.
  const dossier = (await (await page.request.get(`/api/cases/${id}`)).json()) as {
    documents: { analysis: { detectedLabel: string | null } | null }[];
  };
  const read = dossier.documents.filter((doc) => doc.analysis?.detectedLabel).length;
  expect(read, "the heuristic recognises the demo file names").toBeGreaterThan(0);
  await openCase(page, id);

  const line = page.locator("header p").filter({ hasText: "Letti da Avanti" });
  await expect(line).toHaveText(
    new RegExp(`Letti da Avanti ${read} document[oi]\\s*·?\\s*,?\\s*confermati 0`),
  );
  const marked = page.locator("#checklist-section .console-reading");
  await expect(marked).toHaveCount(read);
  await expect(marked.first()).not.toHaveAttribute("data-confirmed");
  // Not by colour alone: the name says it to a screen reader.
  await expect(
    page
      .locator("#checklist-section")
      .getByText(/letto da Avanti, da confermare/)
      .first(),
  ).toBeAttached();

  const row = page
    .locator("#checklist-section li")
    .filter({ has: page.locator(".console-reading") })
    .first();
  await row.getByRole("button", { name: "Verifica" }).click();
  await expect(row.locator(".console-reading")).toHaveAttribute("data-confirmed", "true");
  await expect(line).toHaveText(/confermati 1/);
});
