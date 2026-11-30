// What a citizen sees when the network fails mid-load. node robust.mjs
import { BASE, launch, newContext } from "./lib.mjs";
const SHOTS = new URL("./shots/", import.meta.url).pathname;
const browser = await launch();
const text = (page) =>
  page.evaluate(() => document.body.innerText.replace(/\s+/g, " ").trim().slice(0, 220));

async function token() {
  const r = await fetch(`${BASE}/api/intake`, {
    method: "POST",
    headers: { Origin: BASE, "content-type": "application/json" },
    body: JSON.stringify({
      officeSlug: "demo-milano-centro",
      language: "it",
      privacyAccepted: true,
    }),
  });
  return (await r.json()).token;
}

// 1) All scripts lost after the HTML and CSS (connection drops), waited 15 s.
for (const [label, path] of [
  ["/s", "/s/demo-milano-centro"],
  ["/pratica", `/pratica/${await token()}`],
  ["/", "/"],
]) {
  const ctx = await newContext(browser, "phone");
  const page = await ctx.newPage();
  await page.route(/\/_next\/static\/chunks\/.+\.js/, (r) => r.abort("internetdisconnected"));
  await page.goto(BASE + path, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(15000);
  await page.screenshot({ path: SHOTS + `nojs-${label.replace(/\//g, "") || "home"}.png` });
  console.log(`[JS perso] ${label}: «${await text(page)}»`);
  if (label === "/s") {
    await page
      .getByText("Ho letto l'informativa e voglio iniziare")
      .click()
      .catch(() => {});
    await page
      .getByRole("button", { name: "Inizia" })
      .click()
      .catch((e) => console.log("  click fallito", e.message.slice(0, 80)));
    await page.waitForTimeout(4000);
    console.log(
      `  dopo «Inizia»: url ${page.url().replace(BASE, "")} | busy=${await page.locator("[aria-busy=true]").count()} | «${(await text(page)).slice(0, 120)}»`,
    );
  }
  await ctx.close();
}

// 2) Only the last scripts lost (half the bundle arrives).
{
  const ctx = await newContext(browser, "phone");
  const page = await ctx.newPage();
  let n = 0;
  await page.route(/\/_next\/static\/chunks\/.+\.js/, (r) =>
    ++n > 8 ? r.abort("internetdisconnected") : r.continue(),
  );
  await page.goto(`${BASE}/pratica/${await token()}`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(15000);
  await page.screenshot({ path: SHOTS + "halfjs-pratica.png" });
  console.log(`[metà JS] /pratica (${n} script richiesti, dal 9° persi): «${await text(page)}»`);
  await ctx.close();
}

// 3) Scripts arrive, the case request fails (connection drops during loading), then comes back.
{
  const ctx = await newContext(browser, "phone");
  const page = await ctx.newPage();
  let fail = true;
  await page.route(/\/api\/c\/[^/]+$/, (r) =>
    fail ? r.abort("internetdisconnected") : r.continue(),
  );
  const t = await token();
  await page.goto(`${BASE}/pratica/${t}`, { waitUntil: "load" });
  await page.waitForTimeout(6000);
  await page.screenshot({ path: SHOTS + "fetchfail-pratica.png" });
  const alerts = await page.evaluate(() =>
    [...document.querySelectorAll("[role=alert],[role=status],[aria-live]")]
      .map(
        (n) =>
          (n.getAttribute("role") || n.getAttribute("aria-live")) +
          ": " +
          n.textContent.trim().slice(0, 60),
      )
      .filter((s) => s.length > 10),
  );
  console.log(
    `[richiesta persa] /pratica: «${await text(page)}» | regioni vive: ${JSON.stringify(alerts)}`,
  );
  fail = false;
  const retry = page.getByRole("button", { name: /Riprova/ });
  if (await retry.count()) {
    await retry.first().click();
    await page.waitForTimeout(3000);
    console.log(`  dopo «Riprova» con rete tornata: «${(await text(page)).slice(0, 120)}»`);
  } else {
    await page.waitForTimeout(12000);
    console.log(
      `  senza pulsante Riprova; dopo 12 s con rete tornata: «${(await text(page)).slice(0, 120)}»`,
    );
  }
  await ctx.close();
}

// 4) Landing pilot form without scripts: a submission is held forever?
{
  const ctx = await newContext(browser, "laptop");
  const page = await ctx.newPage();
  await page.route(/\/_next\/static\/chunks\/.+\.js/, (r) => r.abort("internetdisconnected"));
  await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(3000);
  const form = page.locator("form").last();
  await form.scrollIntoViewIfNeeded();
  const fields = await form.locator("input:visible,textarea:visible").all();
  for (const f of fields) {
    const type = await f.getAttribute("type");
    if (type === "checkbox") await f.check().catch(() => {});
    else
      await f
        .fill(type === "email" ? "prova@example.com" : type === "tel" ? "021234567" : "Prova")
        .catch(() => {});
  }
  await form
    .locator("button[type=submit],button:not([type])")
    .last()
    .click()
    .catch((e) => console.log("  click", e.message.slice(0, 60)));
  await page.waitForTimeout(4000);
  console.log(
    `[JS perso] modulo pilota inviato: url ${page.url().replace(BASE, "")}, testo vicino al tasto: «${(await form.innerText()).replace(/\s+/g, " ").slice(-160)}»`,
  );
  await ctx.close();
}
await browser.close();
