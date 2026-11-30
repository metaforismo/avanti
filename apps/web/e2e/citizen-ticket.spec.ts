import { expect, test, type Locator, type Page } from "@playwright/test";
import { finishInterview, holdScripts, startCase, submittedCase } from "./helpers";
import { messagesFor } from "../src/lib/citizen/messages";

/*
 * The citizen's ticket (DESIGN.md, «Cittadino»): a stub in the header from the first step, the
 * whole pass in a sheet, and the stamp «Consegnata» when the practice is sent.
 */

const stub = (page: Page) => page.locator("#ticket-stub");

async function lines(target: Locator) {
  return target.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return new Set(Array.from(range.getClientRects(), (rect) => Math.round(rect.top))).size;
  });
}

async function noSideScroll(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
}

test("the stub opens the whole ticket and the keyboard comes back to it", async ({ page }) => {
  const token = await startCase(page, "Devo fare l'ISEE, vivo da solo.");
  await finishInterview(page, token);
  const data = (await (await page.request.get(`/api/c/${token}`)).json()) as {
    reference: string;
  };
  const digits = data.reference.replace(/\D/g, "").slice(-3);
  await page.goto(`/pratica/${token}`);

  // The number as the console's «Avanti!» calls it, and the documents ready out of the required.
  await expect(stub(page)).toHaveAccessibleName(
    new RegExp(`^Il tuo biglietto, numero M ${digits}\\. 0 di \\d+ pronti$`),
  );
  await stub(page).focus();
  await page.keyboard.press("Enter");
  const sheet = page.getByRole("dialog", { name: "Il tuo biglietto" });
  await expect(sheet).toBeVisible();
  await expect(sheet.locator("dd", { hasText: data.reference })).toBeVisible();
  // The four steps as the server sees them, and how long the link works.
  await expect(sheet.getByText("Adesso")).toHaveCount(1);
  await expect(sheet.getByText("Fatto")).toHaveCount(2);
  await expect(sheet.getByText(/^Il link scade il /)).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(stub(page)).toBeFocused();
});

test("sending puts the stamp «Consegnata» on the ticket, already there on reopening", async ({
  page,
}) => {
  const token = await startCase(page, "Devo fare l'ISEE, vivo da solo.");
  await finishInterview(page, token);
  await page.goto(`/pratica/${token}`);
  await page.getByRole("button", { name: "Vai al riepilogo" }).click();
  await page.getByLabel("Cognome").fill("Esempio");
  await page.getByLabel("Telefono").fill("3330000000");
  await page.getByLabel(/Confermo che le informazioni sono vere/).check();
  await page.getByRole("button", { name: "Invia allo sportello" }).click();

  await expect(
    page.getByRole("heading", { name: "Fatto. La pratica è allo sportello." }),
  ).toBeVisible();
  // The stub has become the ticket on the page: one ticket, with its stamp, no generic tick.
  await expect(stub(page)).toHaveCount(0);
  const stamp = page.getByText("Consegnata", { exact: true });
  await expect(stamp).toBeVisible();
  await expect(page.locator("dd", { hasText: /^AV-\d{4}-\d{6}$/ })).toBeVisible();

  // Opened again later: nothing flies in, nothing is pressed again.
  await page.reload();
  await expect(stamp).toBeVisible();
  expect(await stamp.evaluate((element) => element.getAnimations().length)).toBe(0);
});

test("at 320 px in Arabic the stub, the code and the stamp stay whole", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  const m = messagesFor("ar");
  const token = await startCase(page, undefined, "ar");
  await page.goto(`/pratica/${token}`);
  await expect(stub(page)).toBeVisible();
  // 28 px tall and nothing spilling out: number and count on one line, as drawn.
  const drawn = await stub(page)
    .locator("[data-ticket]")
    .evaluate((element) => ({
      height: element.getBoundingClientRect().height,
      fits: element.scrollWidth <= element.clientWidth + 1,
    }));
  expect(drawn).toEqual({ height: 28, fits: true });
  expect(await noSideScroll(page)).toBe(true);

  await stub(page).click();
  const sheet = page.getByRole("dialog", { name: m.ticket.title });
  const code = sheet.locator("dd", { hasText: /^AV-\d{4}-\d{6}$/ });
  await expect(code).toBeVisible();
  await expect(code).toHaveAttribute("dir", "ltr");
  expect(await lines(code)).toBe(1);
  await page.keyboard.press("Escape");

  const { token: sent } = await submittedCase(
    page,
    { firstName: "Biglietto", lastName: "Arabo" },
    { files: 0, language: "ar" },
  );
  await page.goto(`/pratica/${sent}`);
  await expect(page.getByText(m.ticket.stamp, { exact: true })).toBeVisible();
  expect(await lines(page.locator("dd", { hasText: /^AV-\d{4}-\d{6}$/ }))).toBe(1);
  expect(await noSideScroll(page)).toBe(true);
});

test("closing a citizen sheet gives the keyboard back to whoever opened it", async ({ page }) => {
  const token = await startCase(page);
  await page.goto(`/pratica/${token}`);
  for (const [opener, dialog] of [
    [page.getByRole("button", { name: "Aiuto" }), "Assistente"],
    [page.getByRole("button", { name: "I tuoi dati e la privacy" }), "I tuoi dati"],
  ] as const) {
    // The sheets download on first use: the focus must come back after that wait too.
    await opener.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog", { name: dialog })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: dialog })).toBeHidden();
    await expect(opener).toBeFocused();
  }
});

test("while the scripts are on their way a line says the page is arriving", async ({ page }) => {
  const token = await startCase(page);
  const release = await holdScripts(page);
  await page.goto(`/pratica/${token}`, { waitUntil: "domcontentloaded" });
  const arriving = page.locator("[data-arriving]");
  await expect(arriving).toHaveCount(1);
  await expect(arriving).toHaveAttribute("role", "status");
  await expect(arriving).toHaveText("Caricamento…");
  release();
  await expect(page.locator("[inert]")).toHaveCount(0);
  await expect(arriving).toHaveCount(0);
});
