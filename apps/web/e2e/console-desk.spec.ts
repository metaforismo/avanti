import { expect, test, type Page } from "@playwright/test";
import { finishInterview, logIn, openCase, startCase, submittedCase } from "./helpers";

// Demo credentials created by `pnpm db:seed` (see README); never valid outside local demo data.
const DEMO = { email: "operatore@demo.avanti.local", password: "DemoAvanti2027!" };

// Chrome's own moving test picture in place of a webcam, already allowed.
test.use({
  launchOptions: {
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
  },
});

/** A one-pixel PNG, different bytes for each `mark`: the same file twice is refused. */
function photo(name: string, mark: string) {
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );
  return { name, mimeType: "image/png", buffer: Buffer.concat([png, Buffer.from(mark)]) };
}

const missing = (page: Page) =>
  page.getByRole("listitem").filter({ has: page.getByRole("button", { name: /^Aggiungi: / }) });

test("papers brought to the desk go onto their item, and the citizen sees them as the desk's", async ({
  page,
  browser,
}) => {
  await logIn(page, DEMO);
  const { id, token } = await submittedCase(
    page,
    { firstName: "Porta", lastName: "Fotocopie" },
    { files: 1 },
  );
  await openCase(page, id);

  // Picked from the item's own button.
  const row = missing(page).first();
  const chooser = page.waitForEvent("filechooser");
  await row.getByRole("button", { name: /^Aggiungi: / }).click();
  const title = (await row.getByRole("paragraph").first().textContent())!;
  await (await chooser).setFiles(photo("scansione-uno.png", "uno"));
  const filled = page.getByRole("listitem").filter({ hasText: title }).first();
  await expect(filled.getByText("dallo sportello")).toBeVisible();

  // The same bytes again are not a second document.
  const again = page.waitForEvent("filechooser");
  await filled.getByRole("button", { name: /^Aggiungi: / }).click();
  await (await again).setFiles(photo("scansione-uno.png", "uno"));
  await expect(filled.getByText("Questo file è già nel fascicolo.")).toBeVisible();
  await filled.getByRole("button", { name: /^Togli scansione-uno/ }).click();

  // Dropped off any item: it waits to be matched, one choice away.
  await page.getByRole("heading", { name: "Documenti", exact: true }).evaluate((target) => {
    const data = new DataTransfer();
    const bytes = Uint8Array.from(
      atob(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      ),
      (char) => char.charCodeAt(0),
    );
    data.items.add(new File([bytes, "due"], "foglio-due.png", { type: "image/png" }));
    for (const type of ["dragover", "drop"])
      target.dispatchEvent(
        new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }),
      );
  });
  await expect(page.getByRole("heading", { name: "Documenti non abbinati" })).toBeVisible();
  const match = page.getByRole("combobox", { name: "Voce per foglio-due.png" });
  await match.selectOption({ index: 1 });
  await expect(page.getByRole("heading", { name: "Documenti non abbinati" })).toHaveCount(0);

  // The webcam, straight onto the first item still missing.
  await page.getByRole("button", { name: "Webcam" }).click();
  const camera = page.getByRole("dialog", { name: "Fotografa i documenti" });
  await camera.getByRole("button", { name: "Scatta" }).click();
  await camera.getByRole("button", { name: "Usa la foto" }).click();
  await expect(camera.getByText(/^1 foto aggiunta a /)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(camera).toHaveCount(0);
  await expect(page.getByRole("button", { name: /dallo sportello/ })).toHaveCount(3);

  // The history says who and what, never the file's name.
  await expect(page.getByText(/^Documento caricato dallo sportello/).first()).toBeVisible();

  // The citizen, on their own phone, whatever the markup of that step.
  const phone = await browser.newContext({ locale: "it-IT" });
  const citizen = await phone.newPage();
  await citizen.goto(`/pratica/${token}`);
  const state = (await (await citizen.request.get(`/api/c/${token}`)).json()) as {
    documents: { fileName: string; desk?: { operatorName: string | null } | null }[];
  };
  expect(state.documents.filter((doc) => doc.desk)).toHaveLength(3);
  expect(state.documents.every((doc) => !doc.desk?.operatorName)).toBe(true);
  await phone.close();
});

test("the citizen still compiling sees the desk's file and cannot delete or move it", async ({
  page,
  browser,
}) => {
  await logIn(page, DEMO);
  const token = await startCase(page, "Devo fare l'ISEE, vivo da solo.");
  await finishInterview(page, token);
  const { id } = (await (await page.request.get(`/api/c/${token}`)).json()) as { id: string };
  await openCase(page, id);
  const row = missing(page).first();
  const chooser = page.waitForEvent("filechooser");
  await row.getByRole("button", { name: /^Aggiungi: / }).click();
  await (await chooser).setFiles(photo("scansione-sportello.png", "tre"));
  await expect(page.getByRole("button", { name: /dallo sportello/ })).toBeVisible();

  const phone = await browser.newContext({ locale: "it-IT" });
  const citizen = await phone.newPage();
  await citizen.goto(`/pratica/${token}`);
  await expect(citizen.getByText(/Aggiunto dallo sportello/).first()).toBeVisible();
  await expect(
    citizen.getByRole("button", { name: /(Rimuovi|Elimina|Togli).*scansione-sportello/ }),
  ).toHaveCount(0);
  await expect(citizen.getByRole("combobox")).toHaveCount(0);
  await phone.close();
});

test("a correction shows what it changes, and the history keeps the value before", async ({
  page,
}) => {
  await logIn(page, DEMO);
  const { id } = await submittedCase(
    page,
    { firstName: "Nucleo", lastName: "Sbagliato" },
    { files: 0 },
  );
  await openCase(page, id);

  await page
    .getByRole("button", { name: /^Correggi: .*(persone|nucleo)/i })
    .first()
    .click();
  const people = page.getByRole("group", { name: /./ }).filter({ hasText: "Aggiungi persona" });
  await people.getByRole("button", { name: "Aggiungi persona" }).click();
  await people.getByRole("combobox").last().selectOption("figlio");
  await people
    .getByRole("textbox", { name: /^Nome di / })
    .last()
    .fill("Ada");
  await people
    .getByRole("textbox", { name: /^Anno di nascita di / })
    .last()
    .fill("2015");

  // Nothing is saved before the effect is on screen.
  await expect(page.getByText(/Si aggiung(e|ono) ai documenti/)).toBeVisible();
  await expect(page.getByText(/· Ada/).first()).toBeVisible();
  await page.getByRole("button", { name: "Conferma", exact: true }).click();

  await expect(page.getByRole("heading", { name: "Ada", exact: true })).toBeVisible();
  const history = page.locator("#dossier-timeline");
  await expect(history.getByText("Risposta corretta allo sportello")).toBeVisible();
  await expect(history).toContainText("da 1 → a 2");
  // The keyboard is back on the control that opened the correction.
  await expect(
    page.getByRole("button", { name: /^Correggi: / }).and(page.locator(":focus")),
  ).toHaveCount(1);
});

test("a whole case is done from the console alone, from «Nuova pratica» to the review", async ({
  page,
}) => {
  await logIn(page, DEMO);
  await page.getByRole("button", { name: "Nuova pratica" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Nuova pratica" });
  await dialog.getByRole("textbox", { name: /^Nome/ }).last().fill("Senza");
  await dialog.getByRole("textbox", { name: "Cognome" }).last().fill("Smartphone");
  await dialog.getByRole("button", { name: "Compila allo sportello" }).click();

  await expect(page).toHaveURL(/\/console\/pratiche\/[^/]+\?sportello=1$/);
  await page.getByRole("button", { name: "ISEE ordinario", exact: true }).click();
  // The choice of practice is an open question too: the loop starts once the interview replaced it.
  // The name typed in «Nuova pratica» is already there.
  await expect(page.getByRole("textbox", { name: "Nome di Senza", exact: true })).toBeVisible();

  const finish = page.getByRole("button", { name: "Inizia la revisione" });
  const answered = () => page.getByRole("button", { name: /^Correggi: / }).count();
  for (let turn = 0; turn < 40 && !(await finish.isVisible()); turn++) {
    const before = await answered();
    const ask = page.locator("[data-ask]").first();
    await expect(ask).toBeVisible();
    if (await ask.getByRole("textbox", { name: /^Nome di / }).count()) {
      await ask.getByRole("button", { name: "Salva" }).click();
    } else if (await ask.getByRole("spinbutton").count()) {
      const number = ask.getByRole("spinbutton");
      await number.fill((await number.getAttribute("min")) ?? "0");
      await page.keyboard.press("Enter");
    } else if (await ask.getByRole("textbox").count()) {
      await ask.getByRole("textbox").fill("Prova");
      await page.keyboard.press("Enter");
    } else if (await ask.getByRole("button", { name: "No", exact: true }).count())
      await ask.getByRole("button", { name: "No", exact: true }).click();
    else {
      await ask.getByRole("button").first().click();
      const save = ask.getByRole("button", { name: "Salva" });
      if (await save.count()) await save.click();
    }
    await expect.poll(answered).toBeGreaterThan(before);
  }
  await finish.click();
  await expect(page.getByText("In revisione", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Fascicolo compilato allo sportello")).toBeVisible();
});
