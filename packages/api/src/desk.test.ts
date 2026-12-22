import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { PDFDocument } from "pdf-lib";
import {
  answerChanges,
  cases,
  checklistReviews,
  createDatabase,
  documents,
  events,
  offices,
  operators,
  organizations,
  sessions,
  type Database,
} from "@avanti/db";
import {
  AnswersPreview,
  CaseDossier,
  CitizenCase,
  IDEMPOTENCY_HEADER,
  UpdateAnswersResponse,
  type AnswerValue,
  type DeskChange,
} from "@avanti/contracts";
import { getQuestions } from "@avanti/core";
import { AiIntelligence } from "./ai";
import { createApp } from "./app";
import { hashToken } from "./security";
import { MemoryStorage } from "./storage";

const origin = "http://localhost:3400";
const desk = "o".repeat(43),
  stranger = "p".repeat(43);
let db: Database, close: () => Promise<void>, now: Date, storage: MemoryStorage;
const logs: unknown[] = [];
const app = () =>
  createApp({
    db,
    storage,
    ai: new AiIntelligence(),
    clock: () => now,
    publicUrl: origin,
    logger: (record) => logs.push(record),
    errorLogger: (record) => logs.push(record),
  });

function call(
  path: string,
  {
    method = "POST",
    body,
    key,
    as = desk,
  }: { method?: string; body?: unknown; key?: string; as?: string | null } = {},
) {
  return app().request(`/api${path}`, {
    method,
    headers: {
      Origin: origin,
      ...(body instanceof FormData || body === undefined
        ? {}
        : { "Content-Type": "application/json" }),
      ...(key ? { [IDEMPOTENCY_HEADER]: key } : {}),
      ...(as ? { Cookie: `avanti_session=${as}` } : {}),
    },
    ...(body === undefined ? {} : { body: body instanceof FormData ? body : JSON.stringify(body) }),
  });
}
const citizen = (token: string, path = "", options: Parameters<typeof call>[1] = {}) =>
  call(`/c/${token}${path}`, { as: null, ...options });

type Status = (typeof cases.$inferSelect)["status"];
const people = [
  { id: "mario", role: "richiedente", firstName: "Mario", lastName: "Esempio", birthYear: 1980 },
  { id: "lucia", role: "coniuge", firstName: "Lucia", lastName: "Esempio", birthYear: 1982 },
  { id: "ada", role: "figlio", firstName: "Ada", lastName: "Esempio", birthYear: 2015 },
] as const;
function household(): Record<string, AnswerValue> {
  const answers: Record<string, AnswerValue> = {
    household_count: 3,
    members: people.map((person) => ({ ...person })),
    income_members: ["lucia"],
    income_present_mario: false,
    income_present_lucia: true,
    income_present_ada: false,
    housing: "hosted",
    accounts_count: 0,
    properties_count: 0,
    vehicles_count: 0,
  };
  for (const question of getQuestions("isee_ordinario", answers, "it"))
    if (question.kind === "yes_no" && !(question.id in answers)) answers[question.id] = false;
  return answers;
}
let sequence = 0;
async function seed(status: Status, values: Partial<typeof cases.$inferInsert> = {}) {
  const id = `case-${++sequence}`;
  const token = String(sequence).padStart(3, "0").repeat(15).slice(0, 43);
  await db.insert(cases).values({
    id,
    organizationId: "org",
    officeId: "office",
    tokenHash: hashToken(token),
    // Clear of the references the API itself gives out.
    reference: `AV-2026-${String(sequence).padStart(6, "0")}`,
    practiceId: "isee_ordinario",
    language: "it",
    status,
    answers: household(),
    contact: { firstName: "Mario", lastName: "Esempio" },
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    ...(["intake"].includes(status) ? {} : { submittedAt: now.toISOString() }),
    expiresAt: new Date(now.getTime() + 30 * 86400000).toISOString(),
    ...values,
  });
  return { id, token };
}
async function dossier(id: string) {
  const response = await call(`/cases/${id}`, { method: "GET" });
  expect(response.status).toBe(200);
  return CaseDossier.parse(await response.json());
}
async function pdf(title = "") {
  const document = await PDFDocument.create();
  document.setTitle(title);
  document.addPage();
  return document.save();
}
function form(bytes: Uint8Array, checklistItemId?: string, name = "Mario Esempio cud.pdf") {
  const body = new FormData();
  body.set("file", new File([bytes as BlobPart], name, { type: "application/pdf" }));
  if (checklistItemId) body.set("checklistItemId", checklistItemId);
  return body;
}
async function upload(id: string, checklistItemId?: string, bytes?: Uint8Array, key?: string) {
  return call(`/cases/${id}/documents`, {
    body: form(bytes ?? (await pdf(crypto.randomUUID())), checklistItemId),
    key,
  });
}
async function change(id: string, input: DeskChange, options: { key?: string } = {}) {
  const { updatedAt } = await dossier(id);
  return call(`/cases/${id}/answers`, {
    method: "PATCH",
    body: { expectedUpdatedAt: updatedAt, change: input },
    ...options,
  });
}
const eventsOf = async (id: string, type: string) =>
  db
    .select()
    .from(events)
    .where(and(eq(events.caseId, id), eq(events.type, type)));
const required = (view: CaseDossier) =>
  view.checklist.find((item) => item.required && item.status === "missing")!;

beforeAll(async () => {
  ({ db, close } = await createDatabase({ memory: true }));
  for (const suffix of ["", "-b"]) {
    await db.insert(organizations).values({ id: `org${suffix}`, name: "CAF", kind: "caf" });
    await db.insert(offices).values({
      id: `office${suffix}`,
      organizationId: `org${suffix}`,
      slug: `office${suffix}`,
      name: "Sede",
      address: "Esempio",
      city: "Roma",
    });
    await db.insert(operators).values({
      id: `op${suffix}`,
      organizationId: `org${suffix}`,
      name: suffix ? "Altro CAF" : "Olga Sportello",
      email: `op${suffix}@example.invalid`,
      passwordHash: "unused",
      role: "operator",
    });
    await db.insert(sessions).values({
      id: `session${suffix}`,
      operatorId: `op${suffix}`,
      tokenHash: hashToken(suffix ? stranger : desk),
      createdAt: "2027-01-05T09:00:00Z",
      expiresAt: "2027-02-01T00:00:00Z",
    });
  }
}, 60_000);
beforeEach(() => {
  now = new Date("2027-01-05T10:00:00Z");
  storage = new MemoryStorage();
  logs.length = 0;
});
afterAll(async () => close());

it("stores a paper brought to the desk on its item, says who, and keeps the name out of the log", async () => {
  const { id, token } = await seed("submitted");
  const item = required(await dossier(id));
  const response = await upload(id, item.id);
  expect(response.status).toBe(201);
  const view = CaseDossier.parse(await response.json());
  expect(view.documents[0]).toMatchObject({
    checklistItemId: item.id,
    desk: { operatorName: "Olga Sportello" },
  });
  expect(view.checklist.find((entry) => entry.id === item.id)?.status).toBe("uploaded");
  // The review starts with the operator's first act on a case still in the queue.
  expect(view.status).toBe("in_review");
  const [event] = await eventsOf(id, "document.desk_uploaded");
  expect(event).toMatchObject({ actor: "operator", actorId: "op" });
  expect(JSON.stringify([event, logs])).not.toMatch(/Esempio|cud/);

  const seen = CitizenCase.parse(await (await citizen(token, "", { method: "GET" })).json());
  expect(seen.documents[0]?.desk).toEqual({ operatorName: null });
});

it("does not let the citizen delete or move what the desk added", async () => {
  const { id, token } = await seed("intake");
  const view = CaseDossier.parse(await (await upload(id, required(await dossier(id)).id)).json());
  const path = `/documents/${view.documents[0]!.id}`;
  for (const options of [
    { method: "DELETE" },
    { method: "PATCH", body: { checklistItemId: null } },
  ]) {
    const response = await citizen(token, path, options);
    expect(response.status).toBe(409);
    expect((await response.json()).error.message).toContain("sportello");
  }
  expect(await db.select().from(documents).where(eq(documents.caseId, id))).toHaveLength(1);
});

it("answers a lost upload with the first result and refuses a second copy", async () => {
  const { id } = await seed("in_review");
  const item = required(await dossier(id));
  const bytes = await pdf("same");
  const key = "k".repeat(24);
  expect((await upload(id, item.id, bytes, key)).status).toBe(201);
  expect((await upload(id, item.id, bytes, key)).status).toBe(201);
  expect((await upload(id, item.id, bytes)).status).toBe(200);
  expect(await db.select().from(documents).where(eq(documents.caseId, id))).toHaveLength(1);
});

it("keeps other organisations out and refuses closed cases", async () => {
  const { id } = await seed("in_review");
  const { updatedAt } = await dossier(id);
  const edit = {
    expectedUpdatedAt: updatedAt,
    change: { type: "answer", questionId: "housing", value: "rent" },
  };
  const attempts = [
    [`/cases/${id}/documents`, { body: form(await pdf()) }],
    [`/cases/${id}/documents/none`, { method: "PATCH", body: { checklistItemId: null } }],
    [`/cases/${id}/documents/none`, { method: "DELETE" }],
    [`/cases/${id}/answers`, { method: "GET" }],
    [`/cases/${id}/answers/preview`, { body: edit }],
    [`/cases/${id}/answers`, { method: "PATCH", body: edit }],
  ] as const;
  for (const [path, options] of attempts) {
    expect((await call(path, { ...options, as: stranger })).status, path).toBe(404);
    expect((await call(path, { ...options, as: null })).status, path).toBe(401);
  }
  const closed = await seed("closed");
  const version = (await dossier(closed.id)).updatedAt;
  expect((await upload(closed.id)).status).toBe(409);
  for (const [path, method] of [
    ["answers", "PATCH"],
    ["answers/preview", "POST"],
  ] as const)
    expect(
      (
        await call(`/cases/${closed.id}/${path}`, {
          method,
          body: { ...edit, expectedUpdatedAt: version },
        })
      ).status,
    ).toBe(409);
});

it("adds a person: new items, «3 → 4» in the timeline, nothing in the audit values", async () => {
  const { id } = await seed("in_review");
  const before = await dossier(id);
  const input: DeskChange = {
    type: "answer",
    questionId: "members",
    value: [
      ...before.household,
      { role: "figlio", firstName: "Bruno", lastName: "Esempio", birthYear: 2020 },
    ],
  };
  const body = { expectedUpdatedAt: before.updatedAt, change: input };
  const preview = AnswersPreview.parse(
    await (await call(`/cases/${id}/answers/preview`, { body })).json(),
  );
  expect(preview.added.length).toBeGreaterThan(0);
  expect(preview.added.every((item) => item.memberName?.includes("Bruno"))).toBe(true);
  expect(preview.removed).toEqual([]);
  expect(preview.questions).toHaveLength(1);
  // The preview writes nothing.
  expect((await dossier(id)).updatedAt).toBe(before.updatedAt);

  const response = await call(`/cases/${id}/answers`, { method: "PATCH", body });
  expect(response.status).toBe(200);
  const { case: after, interview } = UpdateAnswersResponse.parse(await response.json());
  expect(after.checklist).toHaveLength(before.checklist.length + preview.added.length);
  const line = after.timeline.find((entry) => entry.type === "answer.corrected")!;
  expect(line).toMatchObject({ actor: "operator", actorName: "Olga Sportello" });
  expect(line.changes).toEqual([
    {
      questionId: "members",
      question: "Persone del nucleo",
      previous: null,
      next: "Bruno Esempio (figlio/a), 2020",
    },
    expect.objectContaining({ questionId: "household_count", previous: "3", next: "4" }),
  ]);
  expect(interview.questions.filter((entry) => entry.value === null)).toHaveLength(1);
  const [event] = await eventsOf(id, "answer.corrected");
  expect(event?.metadata).toEqual({ answersCount: 2 });
});

it("keeps the files of a person taken off the household and can put them back", async () => {
  const { id } = await seed("in_review");
  const item = (await dossier(id)).checklist.find((entry) => entry.memberId === "lucia")!;
  await upload(id, item.id);
  await db.insert(checklistReviews).values({
    caseId: id,
    itemId: item.id,
    decision: "verified",
    operatorId: "op",
    reviewedAt: now.toISOString(),
  });
  const before = await dossier(id);
  const input: DeskChange = {
    type: "answer",
    questionId: "members",
    value: before.household.filter((member) => member.id !== "lucia"),
  };
  const preview = AnswersPreview.parse(
    await (
      await call(`/cases/${id}/answers/preview`, {
        body: { expectedUpdatedAt: before.updatedAt, change: input },
      })
    ).json(),
  );
  expect(preview.removed.find((entry) => entry.title === item.title)?.documents).toBe(1);
  expect((await change(id, input)).status).toBe(200);
  const after = await dossier(id);
  expect(after.documents).toMatchObject([{ checklistItemId: null, memberId: null }]);
  const target = after.checklist.find((entry) => entry.memberId === "mario")!;
  const moved = await call(`/cases/${id}/documents/${after.documents[0]!.id}`, {
    method: "PATCH",
    body: { checklistItemId: target.id },
  });
  expect(CaseDossier.parse(await moved.json()).documents[0]?.checklistItemId).toBe(target.id);
});

it("shows and keeps the dependent answers a correction clears", async () => {
  const answers = household();
  const { id } = await seed("in_review", {
    answers: {
      ...answers,
      accounts_count: 1,
      account_bank_0: "Banca Prova",
      account_type_0: "deposit",
      account_owner_0: "lucia",
      excluded_savings: false,
    },
  });
  await change(id, { type: "answer", questionId: "accounts_count", value: 0 });
  const rows = await db.select().from(answerChanges).where(eq(answerChanges.caseId, id));
  expect(rows.find((row) => row.position === 0)).toMatchObject({ previous: "1", next: "0" });
  expect(rows.find((row) => row.questionId === "account_owner_0")).toMatchObject({
    previous: "Lucia Esempio",
    next: null,
  });
});

it("refuses an edit made on an old reading and repeats a lost one only once", async () => {
  const { id } = await seed("in_review");
  const { updatedAt } = await dossier(id);
  const body = {
    expectedUpdatedAt: updatedAt,
    change: { type: "answer", questionId: "housing", value: "owned" },
  };
  const key = "h".repeat(24);
  const send = (options = {}) =>
    call(`/cases/${id}/answers`, { method: "PATCH", body, ...options });
  expect((await send({ key })).status).toBe(200);
  expect((await send({ key })).status).toBe(200);
  expect((await send()).status).toBe(409);
  expect((await call(`/cases/${id}/answers/preview`, { body })).status).toBe(409);
  expect(await eventsOf(id, "answer.corrected")).toHaveLength(1);
});

it("rejects a value the question does not accept, in words", async () => {
  const { id } = await seed("in_review");
  const wrong = await change(id, { type: "answer", questionId: "housing", value: "castello" });
  expect(wrong.status).toBe(400);
  expect((await change(id, { type: "answer", questionId: "nope", value: true })).status).toBe(409);
  expect((await change(id, { type: "practice", practiceId: "modello_730" })).status).toBe(409);
  expect((await change(id, { type: "skip", questionId: "housing" })).status).toBe(400);
});

it("puts a ready dossier back under review and withdraws nothing it did not judge", async () => {
  const { id } = await seed("ready", { reviewStartedAt: now.toISOString() });
  const before = await db.select().from(cases).where(eq(cases.id, id));
  await change(id, { type: "answer", questionId: "housing", value: "rent" });
  const [after] = await db.select().from(cases).where(eq(cases.id, id));
  expect(after!.status).toBe("in_review");
  // Not operator work: the content version moves, so a «quasi pronta» on it is stale.
  expect(Date.parse(after!.contentVersion)).toBeGreaterThan(Date.parse(before[0]!.contentVersion));
});

it("closes the request to the citizen once the desk has everything it asked for", async () => {
  const { id } = await seed("in_review");
  for (const item of (await dossier(id)).checklist.filter((entry) => entry.required))
    await upload(id, item.id);
  const item = (await dossier(id)).checklist.find((entry) => entry.required)!;
  const asked = await call(`/cases/${id}/requests`, {
    body: {
      expectedUpdatedAt: (await dossier(id)).updatedAt,
      message: "Manca il retro.",
      checklistItemIds: [item.id],
    },
  });
  expect(asked.status).toBe(200);
  expect((await dossier(id)).status).toBe("needs_citizen");
  // Another file leaves the request open.
  await upload(id, (await dossier(id)).checklist.find((entry) => entry.id !== item.id)!.id);
  expect((await dossier(id)).status).toBe("needs_citizen");
  await upload(id, item.id);
  expect((await dossier(id)).status).toBe("in_review");
});

it("does not take a file for the answer to «ci richiami»", async () => {
  const { id } = await seed("in_review");
  await call(`/cases/${id}/requests`, {
    body: {
      expectedUpdatedAt: (await dossier(id)).updatedAt,
      message: "Ci richiami.",
      checklistItemIds: [],
    },
  });
  for (const item of (await dossier(id)).checklist) await upload(id, item.id);
  expect((await dossier(id)).status).toBe("needs_citizen");
});

it("does a whole case at the desk, from the first question to the review", async () => {
  const created = await call("/cases", {
    body: { officeId: "office", language: "ar", citizen: { firstName: "Omar" } },
  });
  expect(created.status).toBe(201);
  const { id } = (await created.json()).case as CaseDossier;
  const status = async () => {
    const { updatedAt } = await dossier(id);
    return call(`/cases/${id}`, {
      method: "PATCH",
      body: { expectedUpdatedAt: updatedAt, status: "in_review" },
    });
  };
  expect((await status()).status).toBe(409);
  let last = await change(id, { type: "practice", practiceId: "assegno_unico" });
  for (let turn = 0; turn < 30; turn++) {
    const { interview } = UpdateAnswersResponse.parse(await last.json());
    const open = interview.questions.find((entry) => entry.value === null)?.question;
    if (!open) break;
    // Italian for the operator, whatever language the citizen reads.
    expect(open.prompt).not.toMatch(/[\u0600-\u06ff]/u);
    const value: AnswerValue =
      open.kind === "members"
        ? [{ role: "richiedente", firstName: "Omar", lastName: "Prova", birthYear: 1990 }]
        : open.kind === "number"
          ? Math.max(1, open.min ?? 0)
          : false;
    last = await change(id, { type: "answer", questionId: open.id, value });
    expect(last.status).toBe(200);
  }
  const response = await status();
  expect(response.status).toBe(200);
  const view = CaseDossier.parse(await response.json());
  expect(view).toMatchObject({ status: "in_review", citizenName: "Omar Prova" });
  expect(view.submittedAt).not.toBeNull();
  expect(view.timeline.map((entry) => entry.label)).toContain("Fascicolo compilato allo sportello");
  // First answers replace nothing: no «before» to keep.
  expect(await db.select().from(answerChanges).where(eq(answerChanges.caseId, id))).toEqual([]);
});

it("deletes only what the desk added, once", async () => {
  const { id, token } = await seed("intake");
  const item = required(await dossier(id));
  await citizen(token, "/documents", { body: form(await pdf("citizen"), item.id) });
  await upload(id, item.id);
  const files = (await dossier(id)).documents;
  const mine = files.find((entry) => entry.desk)!;
  const theirs = files.find((entry) => !entry.desk)!;
  expect((await call(`/cases/${id}/documents/${theirs.id}`, { method: "DELETE" })).status).toBe(
    409,
  );
  const key = "d".repeat(24);
  for (let attempt = 0; attempt < 2; attempt++)
    expect(
      (await call(`/cases/${id}/documents/${mine.id}`, { method: "DELETE", key })).status,
    ).toBe(200);
  expect((await dossier(id)).documents.map((entry) => entry.id)).toEqual([theirs.id]);
});

it("records when the citizen answers again what the desk had corrected", async () => {
  const { id, token } = await seed("needs_citizen");
  await change(id, { type: "answer", questionId: "housing", value: "rent" });
  const turn = (body: unknown) => citizen(token, "/turn", { body });
  expect((await turn({ type: "edit", questionId: "housing" })).status).toBe(200);
  expect((await turn({ type: "answer", questionId: "housing", value: "owned" })).status).toBe(200);
  // Both corrections may fall in the same millisecond, where their order is not defined.
  const line = (await dossier(id)).timeline.find(
    (entry) => entry.changes && entry.actor === "citizen",
  )!;
  expect(line.changes).toHaveLength(1);
  expect(line.changes![0]).toMatchObject({ questionId: "housing" });
  expect(line.changes![0]!.previous).not.toBe(line.changes![0]!.next);
});

it("lets a citizen's upload and a desk correction land together", async () => {
  const { id, token } = await seed("needs_citizen");
  const view = await dossier(id);
  const item = view.checklist.find((entry) => entry.memberId === "mario")!;
  const [uploaded, corrected] = await Promise.all([
    citizen(token, "/documents", { body: form(await pdf("together"), item.id) }),
    call(`/cases/${id}/answers`, {
      method: "PATCH",
      body: {
        expectedUpdatedAt: view.updatedAt,
        change: { type: "answer", questionId: "housing", value: "rent" },
      },
    }),
  ]);
  expect(uploaded.status).toBe(201);
  // Whichever took the lock second either sees the other's work or is told to read it again.
  expect([200, 409]).toContain(corrected.status);
  expect((await dossier(id)).documents).toHaveLength(1);
});
