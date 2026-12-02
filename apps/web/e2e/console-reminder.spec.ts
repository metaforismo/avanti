import { expect, test } from "@playwright/test";
import { finishInterview, logIn, startCase } from "./helpers";

// Demo credentials created by `pnpm db:seed`; never valid outside local demo data.
const OPERATOR = { email: "operatore@demo.avanti.local", password: "DemoAvanti2027!" };

test("a citizen who started and never sent gets a reminder in Arabic, prepared by the desk", async ({
  page,
  context,
}) => {
  test.slow();
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  // Interview done, nothing uploaded, nothing sent: «In compilazione».
  const token = await startCase(page, "Devo fare l'ISEE, vivo da solo", "ar");
  await finishInterview(page, token);
  const citizen = (await (await page.request.get(`/api/c/${token}`)).json()) as {
    id: string;
    reference: string;
    checklist: { required: boolean }[];
  };
  const missing = citizen.checklist.filter((item) => item.required).length;
  expect(missing).toBeGreaterThan(0);

  await logIn(page, OPERATOR);
  await page.goto(`/console/pratiche/${citizen.id}`);
  await expect(page.getByRole("heading", { name: "Documenti", exact: true })).toBeVisible();
  await expect(
    page.getByText("Non l’ha ancora inviata: nessun promemoria parte da solo."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Avvisa il cittadino" }).click();

  const notice = page.getByRole("dialog", { name: "Avvisa il cittadino" });
  const preview = notice.getByRole("region", { name: "Anteprima del messaggio" });
  await expect(preview.locator('p[lang="ar"]')).toContainText(citizen.reference);
  // The count sits in a bidi isolate inside the Arabic line.
  await expect(preview.locator('p[lang="ar"]')).toContainText(
    new RegExp(`عدد الوثائق المتبقية للرفع: \\W*${missing}\\W*\\.`),
  );
  await expect(preview.locator('p[lang="it"]')).toContainText("non è ancora stata inviata");
  await expect(preview.locator('p[lang="it"]')).toContainText(
    new RegExp(`Documenti ancora da caricare: \\W*${missing}\\W*\\.`),
  );

  const recorded = page.waitForResponse(
    (r) =>
      r.url().endsWith(`/api/cases/${citizen.id}/citizen-handoff/events`) && r.status() === 204,
  );
  await notice.getByRole("button", { name: "Copia il messaggio" }).click();
  await recorded;
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain("Riprendi dal link che hai salvato");

  // On the case: who prepared it, so a colleague does not send it twice.
  await notice.getByRole("button", { name: "Chiudi" }).click();
  await expect(page.getByText(/^Messaggio copiato da Operatore Demo/)).toBeVisible();
});
