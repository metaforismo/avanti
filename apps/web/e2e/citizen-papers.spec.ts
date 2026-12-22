import { expect, test, type Page } from "@playwright/test";
import type { AnswerValue, CitizenCase, Language, Question } from "@avanti/contracts";
import { citizenReady, origin, startCase } from "./helpers";
import { messagesFor } from "../src/lib/citizen/messages";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);
/** A photo of its own for each name: the server tells files apart by their bytes. */
const photo = (name: string) => ({
  name,
  mimeType: "image/png",
  buffer: Buffer.concat([PNG, Buffer.from(name)]),
});

const MEMBERS = [
  { role: "richiedente", firstName: "Maria", lastName: "Esempio", birthYear: 1986 },
  { role: "coniuge", firstName: "Luca", lastName: "Esempio", birthYear: 1984 },
  { role: "figlio", firstName: "Anna", lastName: "Esempio", birthYear: 2015 },
  { role: "figlio", firstName: "Marco", lastName: "Esempio", birthYear: 2018 },
];

/** Two adults with an income and an account each, two children, rent, one car. */
function familyAnswer(q: Question): AnswerValue {
  if (q.id === "household_count") return 4;
  if (q.kind === "members") return MEMBERS as AnswerValue;
  if (q.id === "accounts_count") return 2;
  if (q.id === "vehicles_count") return 1;
  if (q.id === "properties_count") return 0;
  if (q.id === "housing") return "rent";
  if (q.id.startsWith("account_type_")) return "deposit";
  if (q.id.startsWith("account_bank_")) return q.id.endsWith("0") ? "Intesa" : "Poste";
  if (q.id.startsWith("account_owner_")) return q.options![q.id.endsWith("0") ? 0 : 1]!.value;
  if (q.id === "income_members")
    return q.options!.filter((o) => /Maria|Luca/.test(o.label)).map((o) => o.value);
  if (q.kind === "yes_no") return false;
  if (q.kind === "number") return q.min ?? 0;
  if (q.kind === "single_choice") return q.options![0]!.value;
  if (q.kind === "multi_choice") return [q.options![0]!.value];
  return q.kind === "date" ? "2025-06-01" : "Prova";
}

async function read(page: Page, token: string) {
  return (await (await page.request.get(`/api/c/${token}`)).json()) as CitizenCase;
}

async function family(page: Page, language: Language = "it") {
  const token = await startCase(page, "Devo fare l'ISEE");
  for (let i = 0; i < 60; i++) {
    const { nextQuestion } = await read(page, token);
    if (!nextQuestion) break;
    const answered = await page.request.post(`/api/c/${token}/turn`, {
      headers: origin(),
      data: { type: "answer", questionId: nextQuestion.id, value: familyAnswer(nextQuestion) },
    });
    expect(answered.ok(), `${nextQuestion.id}: ${await answered.text()}`).toBeTruthy();
  }
  if (language !== "it")
    await page.request.put(`/api/c/${token}/language`, { headers: origin(), data: { language } });
  await page.goto(`/pratica/${token}`);
  await expect(
    page.getByRole("heading", { level: 1, name: messagesFor(language).docs.title }),
  ).toBeVisible();
  await citizenReady(page);
  return token;
}

const together = (page: Page) => page.locator('[aria-labelledby="add-together"] input[multiple]');
const tray = (page: Page) => page.locator('[aria-labelledby="papers-to-sort"]');
/** Files are sent one after the other and read in the background: the longest wait here. */
const READING = { timeout: 45_000 };
const row = (page: Page, name: string) =>
  tray(page).getByRole("listitem").filter({ hasText: name });

test("a family adds its papers together and says where each one goes", async ({ page }) => {
  const token = await family(page);
  // One card per kind of paper, one bank certificate per account.
  await expect(
    page.getByRole("heading", { level: 3, name: /^Attestazione della banca/ }),
  ).toHaveCount(1);
  await expect(page.locator('li[id^="item-bank_certificate"]')).toHaveCount(2);

  await together(page).setInputFiles([
    photo("contratto affitto.png"),
    photo("tessera sanitaria.png"),
    photo("IMG_2041.png"),
  ]);
  await expect(tray(page).getByRole("heading")).toHaveText("3 documenti da sistemare", READING);
  // Nothing counts yet: a suggestion is not an answer.
  await expect(page.getByText(/0 di \d+ pronti/)).toBeVisible();
  expect((await read(page, token)).documents.every((doc) => !doc.checklistItemId)).toBe(true);
  await expect(tray(page).getByText(/sembra a posto/)).toHaveCount(0);

  // Only the name speaks, and the page says so.
  const rent = row(page, "contratto affitto.png");
  await expect(rent.getByText("Dal nome del file sembra:")).toBeVisible(READING);
  await rent.getByRole("button", { name: "Sì, è questo" }).click();
  await expect(page.getByRole("status").filter({ hasText: /^Messo in: Contratto/ })).toBeFocused();
  await expect(page.getByText(/1 di \d+ pronti/)).toBeVisible();

  // Four people have a health card: the question is whose it is.
  const card = row(page, "tessera sanitaria.png");
  await expect(card.getByText("Di chi è?")).toBeVisible(READING);
  await card.getByRole("button", { name: "Luca" }).click();
  await expect(page.getByText(/2 di \d+ pronti/)).toBeVisible();

  // Nothing to go on: the missing papers as big choices.
  const unknown = row(page, "IMG_2041.png");
  await expect(unknown.getByText("Che documento è?")).toBeVisible(READING);
  await unknown.getByRole("button", { name: "Scegli dalla lista" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /^Documento d.identità/ })
    .first()
    .click();
  await expect(tray(page)).toHaveCount(0);
  await expect(page.getByText(/3 di \d+ pronti/)).toBeVisible();
});

test("a suggestion can be refused, and a document moved later", async ({ page }) => {
  const token = await family(page);
  await together(page).setInputFiles(photo("contratto affitto.png"));
  await row(page, "contratto").getByRole("button", { name: "No, è un altro" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Attestazione.*Intesa/ })
    .click();
  await expect(tray(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Sposta: contratto affitto.png" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Attestazione.*Poste/ })
    .click();
  await expect
    .poll(async () => (await read(page, token)).documents[0]!.checklistItemId)
    .toMatch(/^bank_certificate:account_1/);
});

test("one photo with two papers goes on both items", async ({ page }) => {
  const token = await family(page);
  await together(page).setInputFiles(photo("IMG_3000.png"));
  await row(page, "IMG_3000").getByRole("button", { name: "Scegli dalla lista" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "Qui dentro ci sono più documenti" }).click();
  await expect(sheet.getByRole("button", { name: "Conferma" })).toBeDisabled();
  await sheet.getByRole("button", { name: /tessera sanitaria.*Anna/ }).click();
  // The file is read meanwhile: the list open on it must not start over.
  await expect
    .poll(async () => (await read(page, token)).documents[0]!.status, { timeout: 60_000 })
    .not.toBe("processing");
  await expect(tray(page).getByText("Sto controllando il documento…")).toHaveCount(0);
  await expect(sheet.getByRole("button", { name: /tessera sanitaria.*Anna/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await sheet.getByRole("button", { name: /tessera sanitaria.*Marco/ }).click();
  await sheet.getByRole("button", { name: "Conferma" }).click();
  await expect(page.getByText(/2 di \d+ pronti/)).toBeVisible();
  const { documents } = await read(page, token);
  expect(new Set(documents.map((doc) => doc.checklistItemId)).size).toBe(2);
});

test("duplicates and files that can't be used are told apart, the rest goes on", async ({
  page,
}) => {
  await family(page);
  await together(page).setInputFiles([photo("a.png")]);
  await expect(row(page, "a.png")).toBeVisible();
  await together(page).setInputFiles([
    photo("a.png"),
    { name: "appunti.docx", mimeType: "application/octet-stream", buffer: Buffer.from("PK00") },
    {
      name: "troppo-grande.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.concat([Buffer.from("%PDF-1.4"), Buffer.alloc(4.5 * 1024 * 1024)]),
    },
    photo("b.png"),
  ]);
  const add = page.locator('[aria-labelledby="add-together"]');
  await expect(add.getByText(/Questo file c.era già/)).toBeVisible();
  await expect(add.getByText(/non è supportato/)).toBeVisible();
  await expect(add.getByText(/troppo grande\. Il massimo/)).toBeVisible();
  await expect(row(page, "b.png")).toBeVisible();
  await expect(tray(page).getByRole("heading")).toHaveText("2 documenti da sistemare");
});

test("the network drops halfway: what arrived stays, the rest is sent again in one tap", async ({
  page,
}) => {
  await family(page);
  let down = true;
  let posts = 0;
  await page.route(/\/documents$/, (route) =>
    route.request().method() === "POST" && down && ++posts > 1 ? route.abort() : route.fallback(),
  );
  await together(page).setInputFiles(["1.png", "2.png", "3.png", "4.png"].map(photo));
  await expect(page.getByRole("button", { name: "Riprova tutti" })).toBeVisible();
  await expect(tray(page).getByRole("heading")).toHaveText("Un documento da sistemare");
  down = false;
  await page.getByRole("button", { name: "Riprova tutti" }).click();
  await expect(tray(page).getByRole("heading")).toHaveText("4 documenti da sistemare");
});

test("closing the page midway: what arrived waits to be sorted, the rest is named", async ({
  page,
}) => {
  const token = await family(page);
  await page.route(/\/documents$/, (route) =>
    route.request().method() === "POST" && route.request().postData()?.includes("persa")
      ? undefined // never answered: still going up when the page closes
      : route.fallback(),
  );
  await together(page).setInputFiles([photo("arrivata.png"), photo("persa.png")]);
  await expect(row(page, "arrivata.png")).toBeVisible();
  const again = await page.context().newPage();
  await page.close({ runBeforeUnload: false });
  await again.goto(`/pratica/${token}`);
  await expect(row(again, "arrivata.png")).toBeVisible();
  await expect(
    again.getByText(/Un file non è arrivato: la pagina si è chiusa prima/),
  ).toBeVisible();
  await again.reload();
  await expect(row(again, "arrivata.png")).toBeVisible();
  await expect(again.getByText(/Un file non è arrivato/)).toHaveCount(0);
});

for (const language of ["it", "ar", "uk", "fr"] as const)
  test(`the papers fit a 320px phone (${language})`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await family(page, language);
    const m = messagesFor(language);
    await together(page).setInputFiles([
      photo("contratto affitto con un nome lunghissimo senza spazi_2026_12_21_definitivo.png"),
      photo("tessera sanitaria.png"),
    ]);
    await expect(tray(page).getByRole("listitem")).toHaveCount(2, READING);
    await expect(tray(page).getByText(m.docs.seemsName)).toBeVisible(READING);
    const overflow = await page.evaluate(() => {
      const main = document.querySelector("main")!;
      const box = main.getBoundingClientRect();
      const wide = Array.from(main.querySelectorAll("*"))
        .filter((el) => !el.matches(".sr-only, .sr-only *"))
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && (r.right > box.right + 1 || r.left < box.left - 1);
        })
        .map((el) => `${el.tagName} ${el.textContent?.slice(0, 40)}`);
      const clipped = Array.from(main.querySelectorAll("button"))
        // The text, not scrollWidth: a 44 px touch area wider than the word is not a clipped word.
        .filter((b) => {
          const text = document.createRange();
          text.selectNodeContents(b);
          const [t, r] = [text.getBoundingClientRect(), b.getBoundingClientRect()];
          return r.width > 0 && !b.matches(".sr-only") && t.width > r.width + 1;
        })
        .map((b) => `clipped ${b.textContent?.slice(0, 40)}`);
      const page = document.documentElement;
      return [
        ...wide,
        ...clipped,
        ...(page.scrollWidth > page.clientWidth ? ["page scrolls"] : []),
      ];
    });
    expect(overflow).toEqual([]);
  });
