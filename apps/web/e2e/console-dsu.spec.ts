import { expect, test } from "@playwright/test";
import { logIn, openCase } from "./helpers";

// Demo credentials created by `pnpm db:seed` (see README); never valid outside local demo data.
const DEMO = { email: "operatore@demo.avanti.local", password: "DemoAvanti2027!" };

// Fictitious codes for the seed's «Persona Esempio 9» (born 1985) and her mother (1960).
const APPLICANT = "SMPPSN85A01F205L";
const MOTHER = "SMPMDR60M50L219K";

test("the DSU sheet is filled from the fiscal code typed once, and from the contact", async ({
  page,
}) => {
  await page.goto("/console/accedi");
  await logIn(page, DEMO);
  // Ready, so the sheet opens by itself.
  await openCase(page, "demo-case-9");
  const sheet = page.locator("details", { hasText: "Prospetto DSU" });
  const quadroA = (name: string) =>
    sheet
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: `Nucleo familiare · ${name}` }) });
  const applicant = quadroA("Persona Esempio 9");

  // The e-mail left when sending the case is already there, ready to copy.
  await expect(sheet.getByRole("button", { name: "Copia E-mail (facoltativa)" })).toBeVisible();

  // A wrong last character never leaves the browser and fills nothing.
  const field = applicant.getByRole("textbox", { name: "Codice fiscale di Persona Esempio 9" });
  const patches: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "PATCH" && /\/members\//.test(request.url()))
      patches.push(request.url());
  });
  await field.fill(APPLICANT.slice(0, 15) + "A");
  await applicant.getByRole("button", { name: "Salva" }).click();
  await expect(
    applicant.getByText("Il codice fiscale non torna: controlla l'ultima lettera."),
  ).toBeVisible();
  await expect(field).toHaveAttribute("aria-invalid", "true");
  expect(patches).toHaveLength(0);

  // Typed in lowercase with a space, as from a card held in the other hand.
  await field.fill(`${APPLICANT.slice(0, 8).toLowerCase()} ${APPLICANT.slice(8)}`);
  const saved = page.waitForResponse(
    (response) => /\/members\//.test(response.url()) && response.request().method() === "PATCH",
  );
  await applicant.getByRole("button", { name: "Salva" }).click();
  expect((await saved).status()).toBe(200);

  await expect(applicant.getByText(APPLICANT, { exact: true })).toBeVisible();
  await expect(applicant.getByText("01/01/1985", { exact: true })).toBeVisible();
  await expect(applicant.getByText("MILANO (MI)", { exact: true })).toBeVisible();
  await expect(applicant.getByText("ricavato dal codice fiscale")).toHaveCount(3);
  // Nothing left to open a document for: date, place and sex are values to copy.
  await expect(applicant.getByRole("button", { name: /^Apri / })).toHaveCount(0);

  const mother = quadroA("Madre Esempio 9");
  await mother.getByRole("textbox", { name: "Codice fiscale di Madre Esempio 9" }).fill(MOTHER);
  await mother.getByRole("button", { name: "Salva" }).click();
  await expect(mother.getByText("10/08/1960", { exact: true })).toBeVisible();
  await expect(mother.getByText("TORINO (TO)", { exact: true })).toBeVisible();
  await expect(mother.getByText("F", { exact: true })).toBeVisible();

  // The code can be corrected: «Modifica» brings the field back with the value in it.
  await applicant
    .getByRole("button", { name: "Modifica codice fiscale di Persona Esempio 9" })
    .click();
  await expect(
    applicant.getByRole("textbox", { name: "Codice fiscale di Persona Esempio 9" }),
  ).toHaveValue(APPLICANT);
  await applicant.getByRole("button", { name: "Annulla" }).click();
  await expect(applicant.getByText(APPLICANT, { exact: true })).toBeVisible();

  // An emptied field removes the code: the seed is left as it was for the other specs.
  for (const [quadro, name] of [
    [applicant, "Persona Esempio 9"],
    [mother, "Madre Esempio 9"],
  ] as const) {
    await quadro.getByRole("button", { name: `Modifica codice fiscale di ${name}` }).click();
    await quadro.getByRole("textbox", { name: `Codice fiscale di ${name}` }).fill("");
    await quadro.getByRole("button", { name: "Salva" }).click();
    await expect(quadro.getByText("ricavato dal codice fiscale")).toHaveCount(0);
  }
});
