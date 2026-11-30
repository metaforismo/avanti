// Interaction latency (Event Timing, INP-style: the longest event of each interaction).
// node inp.mjs [reps]
import { BASE, OBSERVERS, apiLogin, launch, newContext } from "./lib.mjs";

const REPS = Number(process.argv[2] ?? 3);
const browser = await launch();

async function measure(page, label, act) {
  await page.evaluate(() => (window.__perf.events = []));
  await act();
  await page.waitForTimeout(800);
  const ev = await page.evaluate(() => window.__perf.events);
  const byId = new Map();
  for (const e of ev) if (!byId.has(e.id) || byId.get(e.id).d < e.d) byId.set(e.id, e);
  const worst = [...byId.values()].sort((a, b) => b.d - a.d)[0];
  return worst
    ? {
        label,
        d: Math.round(worst.d),
        input: Math.round(worst.input),
        proc: Math.round(worst.proc),
        pres: Math.round(worst.pres),
        name: worst.name,
      }
    : { label, d: 0 };
}

async function cpu(page, rate) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate });
}

const rows = [];
const push = (r, profile) => {
  rows.push({ ...r, profile });
  console.log(
    profile.padEnd(10),
    r.label.padEnd(34),
    "dur",
    r.d,
    "input",
    r.input,
    "proc",
    r.proc,
    "pres",
    r.pres,
    r.name ?? "",
  );
};

for (let rep = 0; rep < REPS; rep++) {
  // Citizen: answer the first interview question with a tap (phone, CPU 4x).
  {
    const ctx = await newContext(browser, "phone");
    const started = await ctx.request.post(`${BASE}/api/intake`, {
      headers: { Origin: BASE },
      data: { officeSlug: "demo-milano-centro", language: "it", privacyAccepted: true },
    });
    const { token } = await started.json();
    await ctx.request.post(`${BASE}/api/c/${token}/turn`, {
      headers: { Origin: BASE },
      data: { type: "text", text: "Devo fare l'ISEE, vivo da solo." },
    });
    let q = (await (await ctx.request.get(`${BASE}/api/c/${token}`)).json()).nextQuestion;
    for (let i = 0; i < 10 && q && !["yes_no", "single_choice"].includes(q.kind); i++) {
      const value =
        q.kind === "number"
          ? Math.max(q.min ?? 1, 1)
          : q.kind === "multi_choice"
            ? [q.options[0].value]
            : q.kind === "members"
              ? [{ role: "richiedente", firstName: "Prova" }]
              : q.kind === "date"
                ? "2025-06-01"
                : "Prova";
      await ctx.request.post(`${BASE}/api/c/${token}/turn`, {
        headers: { Origin: BASE },
        data: { type: "answer", questionId: q.id, value },
      });
      q = (await (await ctx.request.get(`${BASE}/api/c/${token}`)).json()).nextQuestion;
    }
    const page = await ctx.newPage();
    await page.addInitScript(OBSERVERS);
    await page.goto(`${BASE}/pratica/${token}`, { waitUntil: "networkidle" });
    await page.waitForTimeout(1500);
    await cpu(page, 4);
    const label =
      q.kind === "yes_no"
        ? /^(No|Sì)$/
        : new RegExp("^" + (q.options?.[0]?.label ?? "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    const target = page
      .getByRole("button", { name: label })
      .or(page.getByRole("radio", { name: label }))
      .first();
    push(await measure(page, `cittadino: risposta (${q.kind})`, () => target.tap()), "phone 4x");
    await ctx.close();
  }
  // Landing: AI switch and peak slider (phone, CPU 4x).
  {
    const ctx = await newContext(browser, "phone");
    const page = await ctx.newPage();
    await page.addInitScript(OBSERVERS);
    await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
    await page.waitForTimeout(1500);
    await cpu(page, 4);
    const sw = page.getByRole("switch").first();
    await sw.scrollIntoViewIfNeeded();
    await page.waitForTimeout(1200);
    push(await measure(page, "landing: interruttore AI", () => sw.tap()), "phone 4x");
    const slider = page.getByRole("slider").first();
    await slider.scrollIntoViewIfNeeded();
    await page.waitForTimeout(1200);
    await slider.focus();
    push(
      await measure(page, "landing: cursore picco (→ ×5)", async () => {
        for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
      }),
      "phone 4x",
    );
    await ctx.close();
  }
  // Console (laptop 1x and 4x «PC lento»).
  for (const rate of [1, 4]) {
    const profile = rate === 1 ? "laptop" : "laptop 4x";
    const ctx = await newContext(browser, "laptop");
    await apiLogin(ctx);
    const page = await ctx.newPage();
    await page.addInitScript(OBSERVERS);
    await page.goto(`${BASE}/console`, { waitUntil: "networkidle" });
    await page.waitForTimeout(1000);
    await cpu(page, rate);
    push(
      await measure(page, "coda: scheda «In revisione»", () =>
        page.getByRole("button", { name: /^In revisione/ }).click(),
      ),
      profile,
    );
    await page.waitForTimeout(1500);
    push(
      await measure(page, "coda: scheda «Pronte»", () =>
        page.getByRole("button", { name: /^Pronte/ }).click(),
      ),
      profile,
    );
    await page.waitForTimeout(1500);
    push(await measure(page, "coda: ⌘K", () => page.keyboard.press("ControlOrMeta+k")), profile);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(500);
    // Dossier: open the viewer on the first document.
    const list = await (await ctx.request.get(`${BASE}/api/cases?status=ready`)).json();
    await page.goto(`${BASE}/console/pratiche/${list.items[0].id}`, { waitUntil: "networkidle" });
    await page.waitForTimeout(1500);
    const doc = page
      .locator("#checklist-section")
      .getByRole("button", { name: "Documento d’identità", exact: true })
      .first();
    push(
      await measure(page, "fascicolo: apre il visore", async () => {
        await doc.click();
        await page
          .getByRole("dialog")
          .waitFor({ timeout: 5000 })
          .catch(() => console.log("  (nessun dialogo)"));
      }),
      profile,
    );
    await page.waitForTimeout(800);
    push(
      await measure(page, "visore: documento seguente (→)", () =>
        page.keyboard.press("ArrowRight"),
      ),
      profile,
    );
    await ctx.close();
  }
}
const agg = new Map();
for (const r of rows) {
  const k = r.profile + " | " + r.label;
  agg.set(k, [...(agg.get(k) ?? []), r.d]);
}
console.log("\nMEDIANS");
for (const [k, v] of agg)
  console.log(k.padEnd(50), v.sort((a, b) => a - b)[Math.floor(v.length / 2)], JSON.stringify(v));
await browser.close();
