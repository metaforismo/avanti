import { expect, test, type Page } from "@playwright/test";
import { finishInterview, origin, startCase, submittedCase } from "./helpers";

/*
 * Bug riprodotti nella caccia di dicembre 2026 (docs/qa/bug-hunt-2026-12.md). Ogni test descrive
 * il comportamento atteso e oggi fallisce: è marcato `test.fixme` perché la suite resti verde.
 * Chi corregge il bug toglie `.fixme` e il test diventa la sua prova.
 */

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

async function openDocuments(page: Page, language: "it" | "ar" = "it") {
  const token = await startCase(page, "Devo fare l'ISEE, vivo da solo", language);
  await finishInterview(page, token);
  await page.goto(`/pratica/${token}`);
  return token;
}

async function uploadByApi(page: Page, token: string, name: string) {
  const data = (await (await page.request.get(`/api/c/${token}`)).json()) as {
    checklist: { id: string }[];
  };
  const uploaded = await page.request.post(`/api/c/${token}/documents`, {
    headers: origin(),
    multipart: {
      file: { name, mimeType: "image/png", buffer: PNG },
      checklistItemId: data.checklist[0]!.id,
    },
  });
  expect(uploaded.ok(), await uploaded.text()).toBeTruthy();
}

// QA-01: il campo del racconto accetta 2000 caratteri, il server ne accetta 1000.
test.fixme("un racconto lungo che il campo accetta non viene rifiutato dal server", async ({
  page,
}) => {
  const token = await startCase(page);
  await page.goto(`/pratica/${token}`);
  const story = "Devo fare l'ISEE per mio figlio che studia e vivo con mia moglie. ".repeat(25);
  const box = page.locator("textarea").first();
  await box.fill(story);
  // Il campo lo tiene tutto (maxLength 2000)…
  expect((await box.inputValue()).length).toBeGreaterThan(1000);
  const turn = page.waitForResponse((r) => r.url().endsWith("/turn"));
  await page.getByRole("button", { name: "Continua" }).first().click();
  // …quindi il server deve accettarlo (oggi: 400 «da 1 a 1000 caratteri»).
  expect((await turn).status()).toBe(200);
});

// QA-02: dopo l'invio il menu lingua resta, ma il cambio risponde 409 e non succede nulla.
test.fixme("dopo l'invio il cittadino può leggere la ricevuta in un'altra lingua", async ({
  page,
}) => {
  const { token } = await submittedCase(page, { firstName: "Lingua", lastName: "Dopo" });
  await page.goto(`/pratica/${token}`);
  await expect(
    page.getByRole("heading", { name: "Fatto. La pratica è allo sportello." }),
  ).toBeVisible();
  const changed = page.waitForResponse((r) => r.url().endsWith("/language"));
  await page.getByRole("button", { name: /^Lingua/ }).click();
  await page.getByRole("menuitemradio", { name: "English" }).click();
  expect((await changed).status()).toBe(200);
  await expect(page.getByRole("button", { name: /^Language/ })).toBeVisible();
});

// QA-03: un 404 su un documento (già eliminato in un'altra scheda, o tornato da una lettura
// vecchia) viene trattato come pratica inesistente: «Link non valido» e link dimenticato.
test.fixme("eliminare un documento già eliminato altrove non dichiara il link non valido", async ({
  page,
  context,
}) => {
  const token = await openDocuments(page);
  await uploadByApi(page, token, "doppio.png");
  await page.reload();
  const other = await context.newPage();
  await other.goto(`/pratica/${token}`);

  for (const tab of [page, other]) {
    const deleted = tab.waitForResponse(
      (r) => r.request().method() === "DELETE" && r.url().includes("/documents/"),
    );
    await tab.getByRole("button", { name: "Elimina: doppio.png" }).click();
    await tab.getByRole("button", { name: "Elimina", exact: true }).click();
    await deleted;
  }
  // La seconda scheda riceve 404 per il documento: la pratica però esiste ancora.
  await expect(other.getByRole("heading", { name: "Link non valido" })).toHaveCount(0);
});

// QA-08: lo stesso file caricato due volte sulla stessa voce diventa due documenti identici.
test.fixme("lo stesso file caricato due volte sulla stessa voce non viene duplicato", async ({
  page,
}) => {
  const token = await openDocuments(page);
  await expect(page.getByRole("heading", { name: "I documenti da preparare" })).toBeVisible();
  for (let i = 0; i < 2; i++) {
    const sent = page.waitForResponse((r) => r.url().endsWith("/documents") && r.ok());
    await page
      .locator("input[type=file][multiple]")
      .first()
      .setInputFiles({ name: "stesso.png", mimeType: "image/png", buffer: PNG });
    await sent;
  }
  const data = (await (await page.request.get(`/api/c/${token}`)).json()) as {
    documents: { fileName: string }[];
  };
  expect(data.documents.filter((d) => d.fileName === "stesso.png")).toHaveLength(1);
});

// QA-09: l'errore del foglio «I tuoi dati» resta lì quando lo si chiude e riapre.
test.fixme("riaprendo «I tuoi dati» non si vede l'errore di un tentativo precedente", async ({
  page,
}) => {
  const token = await startCase(page, "Devo fare l'ISEE, vivo da solo");
  await page.goto(`/pratica/${token}`);
  await page.route(/\/export$/, (route) => route.abort("internetdisconnected"));
  await page.getByRole("button", { name: "I tuoi dati e la privacy" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "Scarica la copia" }).click();
  await expect(sheet.getByRole("alert")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await page.unroute(/\/export$/);
  await page.getByRole("button", { name: "I tuoi dati e la privacy" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toHaveCount(0);
});

// QA-05: il consenso al promemoria ISEE torna vuoto dopo «Modifica documenti».
test.fixme("il consenso al promemoria di rinnovo sopravvive al ritorno ai documenti", async ({
  page,
}) => {
  await openDocuments(page);
  await page.getByRole("button", { name: "Vai al riepilogo" }).click();
  const consent = page.getByRole("checkbox", { name: /rinnovare l'ISEE/ });
  await consent.check();
  await page.getByRole("button", { name: /Modifica documenti/ }).click();
  await page.getByRole("button", { name: "Vai al riepilogo" }).click();
  await expect(page.getByRole("checkbox", { name: /rinnovare l'ISEE/ })).toBeChecked();
});

// QA-06: il controllo email del browser è più largo dello schema del server; il rifiuto arriva
// come «Controlla i dati inseriti.» in italiano anche a chi usa l'arabo, senza indicare il campo.
test.fixme("un'email che il server rifiuta è segnalata sul campo, nella lingua del cittadino", async ({
  page,
}) => {
  await openDocuments(page, "ar");
  await page.getByRole("button", { name: "انتقل إلى الملخص" }).click();
  await page.locator("input[name=firstName]").fill("علي");
  await page.locator("input[name=lastName]").fill("تست");
  await page.locator("input[name=email]").fill("ali@caf.it.");
  await page.locator("input[name=confirmed]").check();
  await page.locator("form button[type=submit]").click();
  await expect(page.getByRole("alert").filter({ hasText: /\S/ }).first()).toBeVisible();
  await expect(page.getByText("Controlla i dati inseriti.")).toHaveCount(0);
});

// QA-10: un PDF valido di 301 pagine viene descritto come illeggibile.
test.fixme("un PDF oltre il limite di pagine dice che sono troppe pagine", async ({ page }) => {
  const token = await startCase(page, "Devo fare l'ISEE, vivo da solo");
  await finishInterview(page, token);
  // 301 pagine vuote 10×10, scritte a mano: xref e oggetti minimi validi.
  const pages = 301;
  const objects: string[] = ["<< /Type /Catalog /Pages 2 0 R >>"];
  const kids = Array.from({ length: pages }, (_, i) => `${i + 3} 0 R`).join(" ");
  objects.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages} >>`);
  for (let i = 0; i < pages; i++)
    objects.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 10 10] >>");
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(Buffer.byteLength(body));
    body += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(body);
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  body += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const response = await page.request.post(`/api/c/${token}/documents`, {
    headers: origin(),
    multipart: {
      file: { name: "lungo.pdf", mimeType: "application/pdf", buffer: Buffer.from(body) },
    },
  });
  expect(response.status()).not.toBe(201);
  expect(await response.text()).not.toContain("non può essere letto");
});

// QA-11: il titolo della scheda resta in italiano per chi ha scelto un'altra lingua.
test.fixme("il titolo della pagina segue la lingua del cittadino", async ({ page }) => {
  const token = await startCase(page, undefined, "ar");
  await page.goto(`/pratica/${token}`);
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");
  await expect(page).not.toHaveTitle(/La tua pratica/);
});
