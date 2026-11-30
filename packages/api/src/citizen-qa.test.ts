import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { PDFDocument } from "pdf-lib";
import { ApiError, CitizenCase, StartIntakeResponse, type Language } from "@avanti/contracts";
import { applyAnswer, nextQuestion, type Answers } from "@avanti/core";
import {
  cases,
  createDatabase,
  documents,
  offices,
  organizations,
  type Database,
} from "@avanti/db";
import { createApp } from "./app";
import { GatewayIntelligence } from "./ai";
import { TURN_TEXT_MAX } from "./conversation-routes";
import { PDF_MAX_PAGES } from "./pdf-pages";
import { MemoryStorage } from "./storage";

/* Citizen bugs of the December 2026 bug hunt (docs/qa/bug-hunt-2026-12.md), on the API side. */

const origin = "http://localhost:3400";
const initial = "2027-01-05T10:00:00.000Z";
let now = new Date(initial);
let db: Database;
let close: () => Promise<void>;
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  ({ db, close } = await createDatabase({ memory: true }));
  await db.insert(organizations).values({ id: "qa-org", name: "CAF sintetico", kind: "caf" });
  await db.insert(offices).values({
    id: "qa-office",
    organizationId: "qa-org",
    slug: "qa",
    name: "Sede",
    address: "Esempio",
    city: "Roma",
  });
  app = createApp({
    db,
    storage: new MemoryStorage(),
    ai: new GatewayIntelligence(),
    clock: () => now,
    background: () => {},
    errorLogger: () => {},
    storageLogger: () => {},
  });
});
afterAll(async () => close?.());
beforeEach(() => {
  now = new Date(initial);
});

function request(path: string, method = "GET", input?: unknown) {
  return app.request(`/api${path}`, {
    method,
    headers: {
      Origin: origin,
      ...(input !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(input === undefined ? {} : { body: JSON.stringify(input) }),
  });
}

async function start(language: Language = "it", interviewed = true) {
  const result = StartIntakeResponse.parse(
    await (
      await request("/intake", "POST", {
        officeSlug: "qa",
        language,
        practiceId: "isee_ordinario",
        privacyAccepted: true,
      })
    ).json(),
  );
  if (!interviewed) return result;
  let answers: Answers = {};
  for (let i = 0; i < 100; i++) {
    const q = nextQuestion("isee_ordinario", answers, "it");
    if (!q) break;
    const value =
      q.kind === "members"
        ? [{ id: "applicant", role: "richiedente", firstName: "Persona", lastName: "Esempio" }]
        : q.kind === "yes_no"
          ? false
          : q.kind === "number"
            ? (q.min ?? 0)
            : q.kind === "single_choice"
              ? q.options![0]!.value
              : q.kind === "multi_choice"
                ? []
                : q.kind === "date"
                  ? "2025-01-01"
                  : "Esempio";
    answers = applyAnswer("isee_ordinario", answers, q.id, value, "it", now);
  }
  await db
    .update(cases)
    .set({ answers, confirmedAnswers: Object.keys(answers) })
    .where(eq(cases.id, result.case.id));
  return { ...result, case: CitizenCase.parse(await (await request(`/c/${result.token}`)).json()) };
}

function upload(token: string, bytes: Uint8Array, name: string, itemId?: string) {
  const form = new FormData();
  const type = name.endsWith(".pdf") ? "application/pdf" : "image/png";
  form.set("file", new File([new Uint8Array(bytes)], name, { type }));
  if (itemId) form.set("checklistItemId", itemId);
  return app.request(`/api/c/${token}/documents`, {
    method: "POST",
    body: form,
    headers: { Origin: origin },
  });
}

async function pdf(pages = 1) {
  const document = await PDFDocument.create();
  for (let i = 0; i < pages; i++) document.addPage([10, 10]);
  return new Uint8Array(await document.save());
}

async function refusal(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  const { error } = ApiError.parse(await response.json());
  expect(error.code).toBe(code);
  return error;
}

const contact = { firstName: "Persona", lastName: "Esempio", email: "persona@example.test" };

it("QA-01: a story as long as the contract allows is a turn, one character more is refused in the citizen's language", async () => {
  expect(TURN_TEXT_MAX).toBe(2000);
  const intake = await start("ar", false);
  const story = "Devo fare l'ISEE per mio figlio che studia e vivo con mia moglie. ";
  const long = story
    .repeat(Math.ceil(1500 / story.length))
    .slice(0, 1500)
    .trim();
  const accepted = await request(`/c/${intake.token}/turn`, "POST", { type: "text", text: long });
  expect(accepted.status).toBe(200);
  const tooLong = await request(`/c/${intake.token}/turn`, "POST", {
    type: "text",
    text: "a".repeat(TURN_TEXT_MAX + 1),
  });
  const error = await refusal(tooLong, 400, "bad_request");
  expect(error.message).toBe("اكتب رسالة من 1 إلى 2000 حرف.");
  expect(error.fields).toEqual({ text: expect.any(String) });
});

it("QA-01: the chat during the interview keeps its own limit and says which one", async () => {
  const intake = await start("bn");
  const response = await request(`/c/${intake.token}/conversation`, "POST", {
    text: "a".repeat(1001),
  });
  expect((await refusal(response, 400, "bad_request")).message).toContain("১০০০");
});

it("QA-02: after sending, the language changes without touching the dossier version; edits stay refused", async () => {
  const intake = await start();
  const sent = await request(`/c/${intake.token}/submit`, "POST", { contact, confirmed: true });
  expect(sent.status).toBe(200);
  const [before] = await db.select().from(cases).where(eq(cases.id, intake.case.id));
  now = new Date("2027-01-05T11:00:00.000Z");

  const changed = await request(`/c/${intake.token}/language`, "PUT", { language: "en" });
  expect(changed.status).toBe(200);
  const view = CitizenCase.parse(await changed.json());
  expect(view.language).toBe("en");
  expect(view.status).toBe("submitted");
  expect(view.checklist[0]!.title).not.toBe(intake.case.checklist[0]!.title);

  const [after] = await db.select().from(cases).where(eq(cases.id, intake.case.id));
  expect(after!.language).toBe("en");
  // The operator's open dossier and any near-ready suggestion are about the same content.
  expect(after!.updatedAt).toBe(before!.updatedAt);
  expect(after!.contentVersion).toBe(before!.contentVersion);
  expect(after!.citizenRequestId).toBe(before!.citizenRequestId);

  await refusal(
    await request(`/c/${intake.token}/turn`, "POST", { type: "text", text: "Ho un'altra auto" }),
    409,
    "conflict",
  );
  await refusal(await upload(intake.token, await pdf(), "dopo.pdf"), 409, "conflict");

  await db.update(cases).set({ status: "closed" }).where(eq(cases.id, intake.case.id));
  await refusal(
    await request(`/c/${intake.token}/language`, "PUT", { language: "fr" }),
    410,
    "link_expired",
  );
});

it("QA-06: a contact the server refuses names the field, not only «check the data»", async () => {
  const intake = await start("ar");
  for (const [input, field] of [
    [{ ...contact, email: "ali@caf.it." }, "contact.email"],
    [{ ...contact, email: "mario..rossi@caf.it" }, "contact.email"],
    [{ ...contact, phone: "3".repeat(31) }, "contact.phone"],
    [{ ...contact, firstName: "a".repeat(81) }, "contact.firstName"],
  ] as const) {
    const response = await request(`/c/${intake.token}/submit`, "POST", {
      contact: input,
      confirmed: true,
    });
    const error = await refusal(response, 400, "bad_request");
    expect(Object.keys(error.fields ?? {})).toEqual([field]);
    // Paths only: what the citizen typed is never echoed back.
    expect(JSON.stringify(error)).not.toContain("caf.it");
  }
});

it("QA-08: the same file twice on the same item is stored once; on another item it is a document of its own", async () => {
  const intake = await start();
  const [first, second] = intake.case.checklist;
  const bytes = await pdf();
  expect((await upload(intake.token, bytes, "stesso.pdf", first!.id)).status).toBe(201);
  const again = await upload(intake.token, bytes, "stesso.pdf", first!.id);
  expect(again.status).toBe(200);
  expect(CitizenCase.parse(await again.json()).documents).toHaveLength(1);
  // Without an item the citizen did not say where it goes: the stored copy is the one.
  expect((await upload(intake.token, bytes, "di-nuovo.pdf")).status).toBe(200);
  expect((await upload(intake.token, bytes, "altra-voce.pdf", second!.id)).status).toBe(201);
  const stored = await db.select().from(documents).where(eq(documents.caseId, intake.case.id));
  expect(stored.map((d) => d.fileName).sort()).toEqual(["altra-voce.pdf", "stesso.pdf"]);
});

it("QA-08: a file deleted by the citizen can be sent again", async () => {
  const intake = await start();
  const bytes = await pdf();
  const view = CitizenCase.parse(await (await upload(intake.token, bytes, "uno.pdf")).json());
  const removed = await request(`/c/${intake.token}/documents/${view.documents[0]!.id}`, "DELETE");
  expect(removed.status).toBe(200);
  expect((await upload(intake.token, bytes, "uno.pdf")).status).toBe(201);
});

it("QA-10: a readable PDF over the page limit says there are too many pages, in the citizen's language", async () => {
  const intake = await start("ar");
  const error = await refusal(
    await upload(intake.token, await pdf(PDF_MAX_PAGES + 1), "lungo.pdf"),
    415,
    "unsupported_file",
  );
  expect(error.fields).toEqual({ file: expect.any(String) });
  expect(error.message).toContain(String(PDF_MAX_PAGES));
  expect(error.message).toMatch(/\p{Script=Arabic}/u);
  expect((await upload(intake.token, await pdf(PDF_MAX_PAGES), "giusto.pdf")).status).toBe(201);
});

it("QA-10: a broken PDF is still «unreadable», without a field", async () => {
  const intake = await start();
  const error = await refusal(
    await upload(intake.token, new TextEncoder().encode("%PDF-1.4 rotto"), "rotto.pdf"),
    415,
    "unsupported_file",
  );
  expect(error.fields).toBeUndefined();
});

it("QA-01: a long story with facts in it keeps a valid reply (the quote is cut to its limit)", async () => {
  const intake = await start("it", false);
  const story = "Devo fare l'ISEE per mio figlio che studia e vivo con mia moglie. ".repeat(25);
  const response = await request(`/c/${intake.token}/turn`, "POST", { type: "text", text: story });
  expect(response.status).toBe(200);
  const view = CitizenCase.parse(await response.json());
  expect(view.conversation?.proposals.length).toBeGreaterThan(0);
  for (const proposal of view.conversation?.proposals ?? [])
    expect(story.startsWith(proposal.evidence)).toBe(true);
});
