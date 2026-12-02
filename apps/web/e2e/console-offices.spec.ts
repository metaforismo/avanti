import { expect, test, type Page } from "@playwright/test";
import { logIn, submittedCase } from "./helpers";

// Demo credentials created by `pnpm db:seed`; never valid outside local demo data.
const OPERATOR = { email: "operatore@demo.avanti.local", password: "DemoAvanti2027!" };
const LORETO = "demo-office-loreto";

const unique = (label: string) => `${label}${Date.now().toString(36)}`;
const officeFilter = (page: Page) => page.getByRole("combobox", { name: "Filtra per sportello" });
const listOf = (page: Page) =>
  page.waitForResponse((r) =>
    /\/api\/cases\?status=submitted&limit=50&officeId=demo-office-loreto$/.test(r.url()),
  );
const nextUpOf = (page: Page) =>
  page.waitForResponse((r) =>
    /\/api\/cases\?status=submitted&limit=50&officeId=demo-office-loreto&assignee=none&sort=waiting$/.test(
      r.url(),
    ),
  );

test("the queue and «Avanti!» show one office, and the choice stays for the next visit", async ({
  page,
}) => {
  const surname = unique("Sportello");
  await submittedCase(
    page,
    { firstName: "Lucia", lastName: surname },
    { officeSlug: "demo-milano-loreto" },
  );
  await submittedCase(page, { firstName: "Carlo", lastName: surname });

  await logIn(page, OPERATOR);
  await expect(page.getByRole("heading", { name: "Pratiche" })).toBeVisible();
  await expect(page.getByText(`Carlo ${surname}`).first()).toBeVisible();

  const [list, nextUp] = await Promise.all([
    listOf(page),
    nextUpOf(page),
    officeFilter(page).selectOption({ label: "Milano Loreto" }),
  ]);
  await expect(page).toHaveURL(new RegExp(`sportello=${LORETO}`));
  // The list, the tab counts and the next number are all Loreto's.
  const body = (await list.json()) as {
    items: { office: { id: string } | null }[];
    counts: Record<string, number>;
  };
  expect(body.items.length).toBeGreaterThan(0);
  expect(body.items.every((item) => item.office?.id === LORETO)).toBe(true);
  const next = (await nextUp.json()) as { items: { office: { id: string } | null }[] };
  expect(next.items.every((item) => item.office?.id === LORETO)).toBe(true);
  await expect(page.getByText(`Lucia ${surname}`).first()).toBeVisible();
  await expect(page.getByText(`Carlo ${surname}`)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Da revisionare/ })).toContainText(
    String(body.counts.submitted),
  );

  // Reloading keeps it (the address bar), and so does coming back without it (the preference).
  await page.reload();
  await expect(officeFilter(page)).toHaveValue(LORETO);
  await page.goto("/console?stato=in_review");
  await expect(officeFilter(page)).toHaveValue(LORETO);
  await expect(page).toHaveURL(new RegExp(`sportello=${LORETO}`));

  // «Tutti gli sportelli» is a choice too: the next visit shows every office.
  await officeFilter(page).selectOption({ label: "Tutti gli sportelli" });
  await expect(page).not.toHaveURL(/sportello=/);
  await page.goto("/console");
  await expect(officeFilter(page)).toHaveValue("");
  await expect(page.getByText(`Carlo ${surname}`).first()).toBeVisible();
});

test("a CAF with one office has no office filter", async ({ page }) => {
  await logIn(page, OPERATOR);
  await page.route(/\/api\/auth\/me$/, async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { offices: unknown[] };
    body.offices = body.offices.slice(0, 1);
    await route.fulfill({ response, json: body });
  });
  await page.goto(`/console?sportello=${LORETO}`);
  await expect(page.getByRole("heading", { name: "Pratiche" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Filtra per pratica" })).toBeVisible();
  await expect(officeFilter(page)).toHaveCount(0);
});
