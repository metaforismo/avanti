import { expect, test } from "@playwright/test";
import { logIn, openCase, openFirstReadyCase, submittedCase } from "./helpers";

// Demo credentials created by `pnpm db:seed`; never valid outside local demo data.
const OPERATOR = { email: "operatore@demo.avanti.local", password: "DemoAvanti2027!" };
const ADMIN = { email: "admin@demo.avanti.local", password: OPERATOR.password };
const CALENDAR = /I tempi sono di calendario: non si confrontano con i minuti di lavoro/;

test("Metriche and the report read the times the same way, never as a saving", async ({ page }) => {
  await logIn(page, ADMIN);
  await page.goto("/console/metriche");
  const time = page.getByRole("region", { name: "Tempo per pratica" });
  await expect(time).toContainText("Revisione in console");
  await expect(time).toContainText("Prima di Avanti");
  await expect(time).toContainText(CALENDAR);
  // No difference of minutes from the declared baseline, in either sign.
  await expect(page.getByText(/[−-]\s?\d+\s?min/)).toHaveCount(0);
  await expect(page.getByText(/rispetto a prima di Avanti/)).toHaveCount(0);

  await page.goto("/console/rapporto");
  await expect(page.getByRole("heading", { name: "Le tre soglie del pilota" })).toBeVisible();
  await expect(page.getByText(CALENDAR)).toBeVisible();
});

test("the report keeps the total and pools the small languages into «Altre lingue»", async ({
  page,
}) => {
  await logIn(page, ADMIN);
  // 60 starts, 3 in Ukrainian and 2 in Bengali, as the API publishes them: the small ones null.
  await page.route(/\/api\/reports\/pilot\?/, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.total = {
      ...body.total,
      starts: 60,
      deliveries: 50,
      byLanguage: [
        { language: "ar", count: 25 },
        { language: "bn", count: null },
        { language: "it", count: 30 },
        { language: "uk", count: null },
      ],
      byPractice: [{ practiceId: "isee_ordinario", count: 60 }],
    };
    body.offices = [];
    await route.fulfill({ response, json: body });
  });
  await page.goto("/console/rapporto");
  const totals = page.getByRole("region", { name: "Cosa è successo nel periodo" });
  await expect(totals.getByText("60", { exact: true })).toBeVisible();
  await expect(totals).not.toContainText("Nascosto perché");
  const who = page.getByRole("region", { name: "Chi ha usato Avanti" });
  const rest = who.locator("div").filter({ hasText: /^Altre lingue/ });
  await expect(rest).toContainText("bengalese, ucraino");
  await expect(rest.getByRole("definition")).toHaveText("5");
});

test("the blind question is asked on a case to review, not on one already ready", async ({
  page,
}) => {
  const mine = await submittedCase(page, { firstName: "Giudizio", lastName: "Cieco" });
  await logIn(page, ADMIN);
  await openFirstReadyCase(page);
  await expect(page.getByText("Prima di guardare: secondo te è pronta?")).toHaveCount(0);
  await openCase(page, mine.id);
  await expect(page.getByText("Prima di guardare: secondo te è pronta?")).toBeVisible();
});
