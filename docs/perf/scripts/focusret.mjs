import { BASE, apiLogin, launch, newContext } from "./lib.mjs";
const browser = await launch();
const ctx = await newContext(browser, "laptop");
await apiLogin(ctx);
const page = await ctx.newPage();
const act = () =>
  page.evaluate(
    () =>
      document.activeElement?.tagName +
      " «" +
      (
        document.activeElement?.getAttribute("aria-label") ||
        document.activeElement?.textContent ||
        ""
      )
        .trim()
        .slice(0, 30) +
      "»",
  );
for (const [path, name] of [
  ["/console", "Nuova pratica"],
  ["/s/demo-milano-centro", "Leggi l'informativa"],
]) {
  for (const how of ["Escape", "Chiudi"]) {
    await page.goto(BASE + path, { waitUntil: "networkidle" });
    const trigger = page.getByRole("button", { name }).or(page.getByRole("link", { name })).first();
    await trigger.focus();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(800);
    const opened = await act();
    if (how === "Escape") await page.keyboard.press("Escape");
    else {
      await page.getByRole("dialog").getByRole("button", { name: "Chiudi" }).first().focus();
      await page.keyboard.press("Enter");
    }
    const samples = [];
    for (const t of [100, 400, 1000, 2000]) {
      await page.waitForTimeout(
        t - (samples.length ? [100, 400, 1000, 2000][samples.length - 1] : 0),
      );
      samples.push(t + "ms: " + (await act()));
    }
    console.log(path, name, "via", how, "| aperto con focus su", opened, "|", samples.join(" | "));
  }
}
await browser.close();
