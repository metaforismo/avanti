import { expect, test, type Page } from "@playwright/test";
import { startCase } from "./helpers";
import { messagesFor } from "../src/lib/citizen/messages";

/**
 * December review, P1, P5 and P11: what the citizen tells in the first story is not asked again.
 * Without AI keys (rules engine), as in the pilots' first days.
 */
async function tell(page: Page, label: string, button: string, story: string) {
  await page.getByLabel(label).fill(story);
  await page.getByRole("button", { name: button, exact: true }).click();
}

async function expectRoles(page: Page, roles: Record<string, number>) {
  for (const [label, count] of Object.entries(roles))
    await expect(page.getByRole("radio", { name: label, checked: true })).toHaveCount(count);
}

test("«ISEE per l'assegno unico»: the story is confirmed and the household list has its roles", async ({
  page,
}) => {
  const it = messagesFor("it");
  const token = await startCase(page);
  await page.goto(`/pratica/${token}`);
  await tell(
    page,
    it.need.title,
    it.need.send,
    "Devo fare l'ISEE per l'assegno unico e la mensa. Vivo con mia moglie e i nostri due figli, ho un conto Intesa e una Postepay, siamo in affitto e abbiamo una macchina.",
  );
  const confirm = page.getByRole("button", { name: it.conversation.confirmAll });
  await expect(confirm).toBeVisible();
  const card = page.locator("section[aria-labelledby=proposals-title]");
  await expect(card).toContainText("Intesa Sanpaolo");
  await expect(card).toContainText("Postepay");
  await confirm.click();
  await expect(page.getByRole("button", { name: it.members.confirm })).toBeVisible();
  await expectRoles(page, { [it.members.roles.coniuge]: 1, [it.members.roles.figlio]: 2 });
});

test("in Arabic the relatives told in the story arrive already chosen", async ({ page }) => {
  const ar = messagesFor("ar");
  const token = await startCase(page, undefined, "ar");
  await page.goto(`/pratica/${token}`);
  await tell(
    page,
    ar.need.title,
    ar.need.send,
    "أحتاج ISEE من أجل إعانة الأطفال، أعيش مع زوجتي وأطفالي الثلاثة",
  );
  await page.getByRole("button", { name: ar.conversation.confirmAll }).click();
  await expect(page.getByRole("button", { name: ar.members.confirm })).toBeVisible();
  await expectRoles(page, { [ar.members.roles.coniuge]: 1, [ar.members.roles.figlio]: 3 });
});

test("two needs in one story: after the tap on ISEE the story comes back to confirm", async ({
  page,
}) => {
  const it = messagesFor("it");
  const token = await startCase(page);
  await page.goto(`/pratica/${token}`);
  await tell(
    page,
    it.need.title,
    it.need.send,
    "Devo fare ISEE e assegno unico. Vivo con mio marito e i due bambini, siamo in affitto.",
  );
  await page.getByRole("button", { name: "ISEE ordinario" }).click();
  const confirm = page.getByRole("button", { name: it.conversation.confirmAll });
  await expect(confirm).toBeVisible();
  await confirm.click();
  await expectRoles(page, { [it.members.roles.coniuge]: 1, [it.members.roles.figlio]: 2 });
  const answers = (await (await page.request.get(`/api/c/${token}`)).json()).answers;
  expect(answers).toMatchObject({ household_count: 4, housing: "rent" });
});

test("the entry promises no time it cannot keep and lists what to keep at hand", async ({
  page,
}) => {
  const it = messagesFor("it");
  await page.goto("/s/demo-milano-centro");
  await expect(page.getByText(it.start.lead)).toBeVisible();
  await expect(page.getByText(/10 minuti|poche domande/)).toHaveCount(0);
  const handy = page.getByText(it.start.keepHandy);
  await expect(page.getByText(it.start.keepHandyItems[0]!)).toBeHidden();
  await handy.click();
  for (const item of it.start.keepHandyItems) await expect(page.getByText(item)).toBeVisible();
});
