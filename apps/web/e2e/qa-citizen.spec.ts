import { expect, test, type Page } from "@playwright/test";
import { finishInterview, origin, startCase, submittedCase, citizenReady } from "./helpers";

/*
 * Bug riprodotti nella caccia di dicembre 2026 (docs/qa/bug-hunt-2026-12.md). Ogni test descrive
 * il comportamento atteso ed è la prova della correzione.
 */

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

async function openDocuments(page: Page, language: "it" | "ar" = "it") {
  const token = await startCase(page, "Devo fare l'ISEE, vivo da solo", language);
  await finishInterview(page, token);
  await page.goto(`/pratica/${token}`);
  await citizenReady(page);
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
test("un racconto lungo che il campo accetta non viene rifiutato dal server", async ({ page }) => {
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

test("vicino al limite il racconto dice quanti caratteri restano", async ({ page }) => {
  const token = await startCase(page);
  await page.goto(`/pratica/${token}`);
  const box = page.getByLabel("Cosa devi fare?");
  await box.fill("a".repeat(1500));
  await expect(page.getByText("1500/2000")).toHaveCount(0);
  await box.fill("a".repeat(2100));
  expect((await box.inputValue()).length).toBe(2000);
  await expect(page.getByText("2000/2000")).toBeVisible();
  await expect(box).toHaveAccessibleDescription(/2000 caratteri su 2000/);
});

// QA-02: dopo l'invio il menu lingua resta, ma il cambio risponde 409 e non succede nulla.
test("dopo l'invio il cittadino può leggere la ricevuta in un'altra lingua", async ({ page }) => {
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
  await expect(
    page.getByRole("heading", { name: "Done. Your application is at the desk." }),
  ).toBeVisible();
  await expect(page).toHaveTitle("Your application · Avanti");
});

test("un cambio di lingua che non riesce lo dice, su qualunque passo", async ({ page }) => {
  const { token } = await submittedCase(page, { firstName: "Lingua", lastName: "Errore" });
  await page.route(/\/language$/, (route) => route.abort("internetdisconnected"));
  await page.goto(`/pratica/${token}`);
  await page.getByRole("button", { name: /^Lingua/ }).click();
  await page.getByRole("menuitemradio", { name: "English" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Connessione assente" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Lingua/ })).toBeVisible();
});

// QA-03: un 404 su un documento (già eliminato in un'altra scheda, o tornato da una lettura
// vecchia) viene trattato come pratica inesistente: «Link non valido» e link dimenticato.
test("eliminare un documento già eliminato altrove non dichiara il link non valido", async ({
  page,
  context,
}) => {
  const token = await openDocuments(page);
  await uploadByApi(page, token, "doppio.png");
  await page.reload();
  // As if started from the office QR: this phone remembers the case.
  await page.evaluate(
    (saved) => localStorage.setItem("avanti:case:demo-milano-centro", saved),
    JSON.stringify({ token, savedAt: Date.now() }),
  );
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
  await expect(other.getByText(/Questo elemento non c[’']è più/)).toBeVisible();
  await expect(other.getByRole("button", { name: "Elimina: doppio.png" })).toHaveCount(0);
  // The case is still remembered on this phone.
  expect(await other.evaluate(() => JSON.stringify(localStorage))).toContain(token);
});

// QA-03: una lettura partita prima di un'eliminazione e arrivata dopo non fa ricomparire il
// documento.
test("una lettura arrivata in ritardo non riporta un documento appena eliminato", async ({
  page,
}) => {
  await page.clock.install();
  const token = await openDocuments(page);
  await uploadByApi(page, token, "vecchio.png");
  await page.reload();
  const remove = page.getByRole("button", { name: "Elimina: vecchio.png" });
  await expect(remove).toBeVisible();
  // The refresh on return is React's: it must be listening before the page "comes back".
  await citizenReady(page);

  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  let readStarted: () => void = () => {};
  const reading = new Promise<void>((resolve) => (readStarted = resolve));
  await page.route(new RegExp(`/api/c/${token}$`), async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const response = await route.fetch();
    readStarted();
    await held;
    await route.fulfill({ response });
  });
  // Back on the page after a while: the refresh leaves, and is held on its way back.
  await page.clock.fastForward(20_000);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await reading;

  const deleted = page.waitForResponse((r) => r.request().method() === "DELETE");
  await remove.click();
  await page.getByRole("button", { name: "Elimina", exact: true }).click();
  expect((await deleted).ok()).toBeTruthy();
  await expect(remove).toHaveCount(0);
  release();
  await page.waitForTimeout(1_000);
  await expect(remove).toHaveCount(0);
});

// QA-08: lo stesso file caricato due volte sulla stessa voce diventa due documenti identici.
test("lo stesso file caricato due volte sulla stessa voce non viene duplicato", async ({
  page,
}) => {
  const token = await openDocuments(page);
  await expect(page.getByRole("heading", { name: "I documenti da preparare" })).toBeVisible();
  for (let i = 0; i < 2; i++) {
    const sent = page.waitForResponse((r) => r.url().endsWith("/documents") && r.ok());
    await page
      .locator('li[id^="item-"] input[type="file"][multiple]')
      .first()
      .setInputFiles({ name: "stesso.png", mimeType: "image/png", buffer: PNG });
    await sent;
  }
  const data = (await (await page.request.get(`/api/c/${token}`)).json()) as {
    documents: { fileName: string }[];
  };
  expect(data.documents.filter((d) => d.fileName === "stesso.png")).toHaveLength(1);
  await expect(page.getByText(/Questo file c[’']era già/)).toBeVisible();
});

// QA-09: l'errore del foglio «I tuoi dati» resta lì quando lo si chiude e riapre.
test("riaprendo «I tuoi dati» non si vede l'errore di un tentativo precedente", async ({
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
test("il consenso al promemoria di rinnovo sopravvive al ritorno ai documenti", async ({
  page,
}) => {
  await openDocuments(page);
  await page.getByRole("button", { name: "Vai al riepilogo" }).click();
  const consent = page.getByRole("checkbox", { name: /rinnovare l[’']ISEE/ });
  await consent.check();
  await page.getByRole("button", { name: /Modifica documenti/ }).click();
  await page.getByRole("button", { name: "Vai al riepilogo" }).click();
  await expect(page.getByRole("checkbox", { name: /rinnovare l[’']ISEE/ })).toBeChecked();
  await page.locator("input[name=firstName]").fill("Consenso");
  await page.locator("input[name=lastName]").fill("Tenuto");
  await page.locator("input[name=email]").fill("consenso@example.test");
  await page.locator("input[name=confirmed]").check();
  const sent = page.waitForRequest((r) => r.url().endsWith("/submit"));
  await page.locator("form button[type=submit]").click();
  expect((await sent).postDataJSON()).toMatchObject({ renewalContactConsent: true });
});

// QA-06: il controllo email del browser è più largo dello schema del server; il rifiuto arriva
// come «Controlla i dati inseriti.» in italiano anche a chi usa l'arabo, senza indicare il campo.
test("un'email che il server rifiuta è segnalata sul campo, nella lingua del cittadino", async ({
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
  // Refused by the browser already, on the field, in Arabic: the same rule as the server.
  await expect(page.locator("input[name=email]")).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("input[name=email]")).toBeFocused();
});

test("un'email rifiutata solo dal server è segnata sul campo, nella lingua del cittadino", async ({
  page,
}) => {
  await openDocuments(page, "ar");
  await page.getByRole("button", { name: "انتقل إلى الملخص" }).click();
  // As if an older page had let it through: the server's refusal names the field.
  await page.route(/\/submit$/, (route) =>
    route.fulfill({
      status: 400,
      contentType: "application/json",
      body: JSON.stringify({
        error: {
          code: "bad_request",
          message: "Controlla i dati inseriti.",
          fields: { "contact.email": "Valore non valido." },
        },
      }),
    }),
  );
  await page.locator("input[name=firstName]").fill("علي");
  await page.locator("input[name=lastName]").fill("تست");
  await page.locator("input[name=email]").fill("ali@caf.it");
  await page.locator("input[name=confirmed]").check();
  await page.locator("form button[type=submit]").click();
  await expect(page.locator("input[name=email]")).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("input[name=email]")).toBeFocused();
  await expect(page.getByText("Controlla i dati inseriti.")).toHaveCount(0);
  await expect(page.getByText("تحقق من الحقول المحددة.")).toBeVisible();
});

test("i campi del contatto tengono quanto accetta il server", async ({ page }) => {
  await openDocuments(page);
  await page.getByRole("button", { name: "Vai al riepilogo" }).click();
  for (const [name, max] of [
    ["firstName", "80"],
    ["lastName", "80"],
    ["phone", "30"],
    ["email", "200"],
  ])
    await expect(page.locator(`input[name=${name}]`)).toHaveAttribute("maxlength", max);
});

// QA-10: un PDF valido di 301 pagine viene descritto come illeggibile.
test("un PDF oltre il limite di pagine dice che sono troppe pagine", async ({ page }) => {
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
test("il titolo della pagina segue la lingua del cittadino", async ({ page }) => {
  const token = await startCase(page, undefined, "ar");
  await page.goto(`/pratica/${token}`);
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");
  await expect(page).not.toHaveTitle(/La tua pratica/);
});

// C1 (revisione design): in arabo la bolla con le parole del cittadino segue il suo testo.
test("in arabo una frase italiana del cittadino resta da sinistra a destra", async ({ page }) => {
  const token = await startCase(page, "Devo fare l'ISEE e ho una macchina.", "ar");
  await page.goto(`/pratica/${token}`);
  const words = page.locator('li[data-from="citizen"] p').filter({ hasText: "una macchina." });
  await expect(words.first()).toBeVisible();
  expect(await words.first().evaluate((p) => getComputedStyle(p).direction)).toBe("ltr");
});

// A2 (audit prestazioni e accessibilità): le scelte del primo passo mostrano il focus.
test("le scelte del primo passo mostrano un anello di focus", async ({ page }) => {
  const token = await startCase(page);
  await page.goto(`/pratica/${token}`);
  const example = page.getByRole("button", { name: /Devo fare l[’']ISEE/ }).first();
  await example.focus();
  await expect(example).toBeFocused();
  // The stamp colour, inset: 8:1 on the row, not a background shift of 1.06:1.
  expect(await example.evaluate((el) => getComputedStyle(el).boxShadow)).toContain(
    "rgb(36, 64, 179)",
  );
});

// A4: in Contrasto elevato la casella del consenso resta una casella.
test("con forced-colors la casella del consenso si vede", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await page.goto("/s/demo-milano-centro");
  const box = page.locator("#consent + span");
  await expect(box).toHaveCSS("border-top-style", "solid");
  expect(parseFloat(await box.evaluate((el) => getComputedStyle(el).borderTopWidth))).toBe(2);
  await page.getByLabel(/Ho letto l[’']informativa e voglio iniziare/).check();
  // Polled: the fill fades in over 150 ms.
  const paper = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await expect
    .poll(() => box.evaluate((el) => getComputedStyle(el).backgroundColor))
    .not.toBe(paper);
});

// P3: titolo e sottotitolo dell'ingresso non partono trasparenti né in ritardo.
test("il titolo dell'ingresso non aspetta una dissolvenza", async ({ page }) => {
  await page.goto("/s/demo-milano-centro");
  for (const text of ["Prepariamo insieme la tua pratica", "Rispondi alle domande e carica"]) {
    const node = page.getByText(text).first();
    await expect(node).toBeVisible();
    expect(await node.evaluate((el) => getComputedStyle(el).animationDelay)).toBe("0s");
    expect(await node.evaluate((el) => getComputedStyle(el).animationName)).toBe("cz-rise-only");
  }
});
