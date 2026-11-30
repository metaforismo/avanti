import { expect, test, type Page } from "@playwright/test";
import { logIn, submittedCase } from "./helpers";

// Demo credentials created by `pnpm db:seed`; never valid outside local demo data.
const OPERATOR = { email: "operatore@demo.avanti.local", password: "DemoAvanti2027!" };
const ADMIN = { email: "admin@demo.avanti.local", password: OPERATOR.password };

const unique = (label: string) => `${label}${Date.now().toString(36)}`;
const NEXT_UP = /\/api\/cases\?status=submitted&limit=50&assignee=none&sort=waiting$/;

/**
 * «Avanti!» calls the next number of the whole desk. Spec files share one database: the ticket
 * is shown only this test's cases, so pressing «Avanti» never takes a demo case another test
 * relies on. The assignment itself goes to the real API.
 */
async function onlyMine(page: Page, surname: string) {
  await page.route(NEXT_UP, async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { items: { citizenName: string | null }[] };
    body.items = body.items.filter((item) => item.citizenName?.endsWith(surname));
    await route.fulfill({ response, json: body });
  });
}

const ticket = (page: Page) => page.getByRole("region", { name: "Prossimo numero" });

test("«Avanti» takes the next number and opens it; a colleague pressing at once gets the next one", async ({
  page,
  browser,
}) => {
  const surname = unique("Biglietto");
  // The oldest first: Anna is the first number, Bruno the next.
  await submittedCase(page, { firstName: "Anna", lastName: surname });
  await submittedCase(page, { firstName: "Bruno", lastName: surname });

  const other = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  const colleague = await other.newPage();
  await logIn(page, OPERATOR);
  await logIn(colleague, ADMIN);
  for (const p of [page, colleague]) {
    await onlyMine(p, surname);
    await p.goto("/console");
    await expect(ticket(p)).toContainText(`Anna ${surname}`);
    // The reason on the ticket is the order's: two fresh cases, the oldest goes first.
    await expect(ticket(p)).toContainText("la più vecchia non assegnata");
  }

  // Both press at the same moment: one gets Anna, the other is told and offered Bruno.
  await Promise.all([
    ticket(page)
      .getByRole("button", { name: /^Avanti/ })
      .click(),
    ticket(colleague)
      .getByRole("button", { name: /^Avanti/ })
      .click(),
  ]);
  const opened = async (p: Page) => /\/console\/pratiche\//.test(p.url());
  await expect.poll(async () => (await opened(page)) || (await opened(colleague))).toBe(true);
  await page.waitForTimeout(500);
  const [winner, loser] = (await opened(page)) ? [page, colleague] : [colleague, page];
  expect(await opened(loser), "only one of the two takes Anna").toBe(false);
  await expect(winner.getByRole("heading", { level: 1 })).toHaveText(`Anna ${surname}`);
  await expect(winner.getByText(/^Assegnata a te$/)).toBeVisible();
  await expect(winner.getByText("In revisione", { exact: true }).first()).toBeVisible();

  await expect(loser.getByRole("status").filter({ hasText: "non è più in coda" })).toBeVisible();
  await expect(ticket(loser)).toContainText(`Bruno ${surname}`);
  // ⌘↵ does the same as the button.
  await loser.keyboard.press("ControlOrMeta+Enter");
  await expect(loser).toHaveURL(/\/console\/pratiche\//);
  await expect(loser.getByRole("heading", { level: 1 })).toHaveText(`Bruno ${surname}`);
  await other.close();
});

test("an empty desk and a desk where everything is taken say so", async ({ page }) => {
  await logIn(page, OPERATOR);
  await page.route(NEXT_UP, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), items: [] } });
  });
  await page.goto("/console");
  // The demo desk has submitted cases: none waiting for someone means all are taken.
  await expect(ticket(page)).toContainText("Le pratiche da revisionare sono già tutte in carico.");
  await expect(ticket(page).getByRole("button")).toHaveCount(0);

  await page.route(/\/api\/cases\?status=submitted&limit=50$/, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({
      response,
      json: { ...body, items: [], counts: { ...body.counts, submitted: 0 } },
    });
  });
  await page.reload();
  await expect(ticket(page)).toContainText("Nessuno in coda. Il prossimo numero arriva qui.");
});

test("an account that may not take cases can still open the next one", async ({ page }) => {
  const surname = unique("Permesso");
  const { id } = await submittedCase(page, { firstName: "Carla", lastName: surname });
  await logIn(page, OPERATOR);
  await onlyMine(page, surname);
  await page.route(`**/api/cases/${id}`, (route) =>
    route.request().method() === "PATCH"
      ? route.fulfill({
          status: 403,
          json: { error: { code: "forbidden", message: "Operazione non consentita." } },
        })
      : route.fallback(),
  );
  await page.goto("/console");
  await ticket(page)
    .getByRole("button", { name: /^Avanti/ })
    .click();
  await expect(page.getByText(/non puoi prendere in carico pratiche/)).toBeVisible();
  await ticket(page)
    .getByRole("button", { name: /^Apri la pratica/ })
    .click();
  await expect(page).toHaveURL(new RegExp(`/console/pratiche/${id}`));
  // Opened, not taken: the case is still nobody's.
  await expect(page.getByText("Non assegnata", { exact: true })).toBeVisible();
});
