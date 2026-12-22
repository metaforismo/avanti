import { expect, test, type Page } from "@playwright/test";
import { apiLogIn, logIn, openCase, origin, submittedCase } from "./helpers";

const OPERATOR = { email: "operatore@demo.avanti.local", password: "DemoAvanti2027!" };
const ADMIN = { email: "admin@demo.avanti.local", password: OPERATOR.password };

// One register for the whole demo CAF: these run in order and leave it off, as they found it.
test.describe.configure({ mode: "serial" });
async function setRegister(page: Page, on: boolean) {
  await apiLogIn(page.request, ADMIN);
  const response = await page.request.patch("/api/settings", {
    headers: origin(),
    data: { pilotTimings: on },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
}
test.afterAll(async ({ browser }) => {
  const page = await browser.newPage({ baseURL: test.info().project.use.baseURL });
  await setRegister(page, false);
  await page.close();
});

const noHorizontalScroll = (page: Page) =>
  expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
    .toBeLessThanOrEqual(0);

test("off by default: an operator cannot turn the register on, an administrator is told what it means", async ({
  page,
}) => {
  await setRegister(page, false);
  await page.context().clearCookies();
  await logIn(page, OPERATOR);
  await page.goto("/console/tempi");
  await expect(page.getByRole("heading", { name: "Il registro è spento" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Accendi il registro" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Rapporto del pilota" })).toHaveCount(0);

  await page.context().clearCookies();
  await logIn(page, ADMIN);
  await page.goto("/console/tempi");
  await page.getByRole("button", { name: "Accendi il registro" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("art. 4 dello Statuto dei lavoratori");
  await dialog.getByRole("button", { name: "Accendi", exact: true }).click();
  await expect(page.getByRole("heading", { name: /Per un confronto mancano/ })).toBeVisible();
});

test("the stopwatch counts, pauses, is corrected by hand, and closing asks one question", async ({
  page,
}) => {
  await setRegister(page, true);
  await page.context().clearCookies();
  const mine = await submittedCase(page, { firstName: "Tempo", lastName: "Misurato" });
  await logIn(page, OPERATOR);
  await openCase(page, mine.id);
  const start = page.getByRole("button", { name: "Conta il tempo" });
  await start.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Metti in pausa" })).toBeFocused();
  await page.getByRole("button", { name: "Metti in pausa" }).click();
  await expect(page.getByText(/di lavoro, in pausa/).or(start)).toBeVisible();

  await page.getByRole("button", { name: /^(Correggi|Scrivi i minuti)$/ }).click();
  const dialog = page.getByRole("dialog", { name: "Minuti di lavoro sulla pratica" });
  await dialog.getByLabel("Minuti").fill("900");
  await dialog.getByRole("button", { name: "Salva" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Scrivi i minuti, da 1 a 600.");
  await dialog.getByLabel("Minuti").fill("18");
  await dialog.getByRole("button", { name: "Salva" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("18 min di lavoro, in pausa")).toBeVisible();
  await page.reload();
  await expect(page.getByText("18 min di lavoro, in pausa")).toBeVisible();

  const closed = await page.request.get(`/api/cases/${mine.id}`);
  const { updatedAt } = await closed.json();
  const patch = await page.request.patch(`/api/cases/${mine.id}`, {
    headers: origin(),
    data: { status: "closed", expectedUpdatedAt: updatedAt },
  });
  expect(patch.ok(), await patch.text()).toBeTruthy();
  await page.reload();
  const question = page.getByRole("region", { name: "Al primo appuntamento aveva tutto?" });
  await question.getByRole("button", { name: "No, mancava…" }).click();
  await question.getByRole("button", { name: "Redditi" }).click();
  await question.getByRole("button", { name: "Salva la risposta" }).click();
  await expect(question.getByRole("status")).toHaveText("Risposta salvata.");
  // Closed: the minutes are in the office's aggregates only.
  const timing = await (await page.request.get(`/api/cases/${mine.id}/timing`)).json();
  expect(timing).toMatchObject({ seconds: null, completeAtFirst: false });
});

test("the total of a case is shown to who has it, not to the head who opens it", async ({
  page,
}) => {
  await setRegister(page, true);
  await page.context().clearCookies();
  const mine = await submittedCase(page, { firstName: "Tempo", lastName: "Riservato" });
  await apiLogIn(page.request, OPERATOR);
  const { updatedAt } = await (await page.request.get(`/api/cases/${mine.id}`)).json();
  const me = await (await page.request.get("/api/auth/me")).json();
  for (const [method, path, data] of [
    ["patch", `/api/cases/${mine.id}`, { assigneeId: me.id, expectedUpdatedAt: updatedAt }],
    ["put", `/api/cases/${mine.id}/timing`, { minutes: 27 }],
  ] as const) {
    const response = await page.request[method](path, { headers: origin(), data });
    expect(response.ok(), await response.text()).toBeTruthy();
  }
  await page.context().clearCookies();
  await logIn(page, ADMIN);
  await openCase(page, mine.id);
  await expect(page.getByRole("button", { name: "Conta il tempo" })).toBeVisible();
  await expect(page.getByText(/27 min/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Scrivi i minuti" })).toHaveCount(0);
});

test("a case done the usual way is added without names, never shows its minutes and can go", async ({
  page,
}) => {
  await setRegister(page, true);
  await page.goto("/console/tempi");
  const add = page.getByRole("button", { name: "Aggiungi il caso" });
  await page.getByLabel("Minuti di lavoro").fill("41");
  for (const wrong of ["ROSSI", "RSSMRA80A01H501U"]) {
    await page.getByLabel("Vostro numero, facoltativo").fill(wrong);
    await add.click();
    await expect(page.getByRole("alert").filter({ hasText: "niente nomi" })).toBeVisible();
  }
  const code = `T-${String(Date.now()).slice(-4)}`;
  await page.getByLabel("Vostro numero, facoltativo").fill(code.toLowerCase());
  await page.getByRole("button", { name: "Sì", exact: true }).click();
  await add.click();
  await expect(page.getByText("Aggiunto: ISEE, 41 min.")).toBeVisible();
  const row = page.getByRole("listitem").filter({ hasText: code });
  await expect(row).toContainText("Aveva tutto");
  await expect(row).not.toContainText("41");
  await row.getByRole("button", { name: `Togli il caso ${code}` }).click();
  await expect(row).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Ultimi casi senza Avanti" })).toBeFocused();
});

test("the report asks for whole months and opens old links on the months they touch", async ({
  page,
}) => {
  await setRegister(page, true);
  const asked = page.waitForRequest(/\/api\/reports\/pilot\?/);
  await page.goto("/console/rapporto?dal=2027-01-07&al=2027-02-15");
  expect((await asked).url()).toContain("from=2027-01-01&to=2027-02-28");
  await expect(page.getByLabel("Da", { exact: true })).toHaveValue("2027-01");
  await expect(page.getByText("Dati insufficienti")).toHaveCount(3);
  await expect(page.getByRole("heading", { name: /^Non si può ancora dire/ })).toBeVisible();
  await expect(page.getByText(/entrano tutti insieme/)).toBeVisible();
  // One end cannot pass the other: the period follows instead of failing.
  await page.getByLabel("a", { exact: true }).selectOption({ index: 0 });
  await page.getByLabel("Da", { exact: true }).selectOption({ index: 0 });
  await expect(page).toHaveURL(/dal=\d{4}-\d{2}-01&al=\d{4}-\d{2}-(28|29|30|31)/);

  await page.getByText("Come contiamo", { exact: true }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: /scarica il registro per mese/ }).click();
  await download;
  // One day of the same month, which would be one person's shift, does not exist for the API.
  const day = await page.request.get("/api/reports/pilot/register?from=2027-01-11&to=2027-01-11");
  expect(day.status()).toBe(400);
});

test("«Andamento» is one place with three views, and none scrolls sideways at 320 px", async ({
  page,
}) => {
  await setRegister(page, true);
  await page.setViewportSize({ width: 320, height: 700 });
  for (const [path, heading] of [
    ["/console/metriche", "Questa settimana"],
    ["/console/rapporto", "Rapporto del pilota"],
    ["/console/tempi", "Registro dei tempi"],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: heading })).toHaveAttribute("aria-current", "page");
    await page.waitForLoadState("networkidle");
    await noHorizontalScroll(page);
  }
});
