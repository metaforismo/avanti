import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { CaseTiming, Operator, PilotReport, PilotTimingsOverview } from "@avanti/contracts";
import {
  cases,
  createDatabase,
  events,
  offices,
  operators,
  organizations,
  pilotTimings,
  rateLimits,
  sessions,
  settings,
  type Database,
} from "@avanti/db";
import { createApp } from "./app";
import { eraseCase, purgeRetainedCases } from "./case-erasure";
import { hashToken, newToken } from "./security";
import { MemoryStorage } from "./storage";

let db: Database;
let close: () => Promise<void>;
let app: ReturnType<typeof createApp>;
const cookies: Record<string, string> = {};
let now: Date;

async function call(method: string, path: string, body?: unknown, who = "normal") {
  return app.request(`/api${path}`, {
    method,
    headers: {
      Cookie: cookies[who]!,
      Origin: "http://localhost:3000",
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const enable = (enabled = true) =>
  call(
    "PATCH",
    "/settings",
    { pilotTimings: enabled, expected: { pilotTimings: !enabled } },
    "admin",
  );
const caseRow = (id: string, values: Partial<typeof cases.$inferInsert> = {}) => ({
  id,
  organizationId: "a",
  officeId: "office-a",
  tokenHash: hashToken(newToken()),
  reference: `AV-${id}`,
  language: "it" as const,
  practiceId: "isee_ordinario" as const,
  status: "ready" as const,
  reviewCompletedAt: "2027-01-18T10:00:00Z",
  createdAt: "2027-01-12T10:00:00Z",
  updatedAt: "2027-01-18T10:00:00Z",
  expiresAt: "2027-04-01T10:00:00Z",
  ...values,
});
const setStatus = async (id: string, status: string) => {
  const [row] = await db.select().from(cases).where(eq(cases.id, id));
  return call("PATCH", `/cases/${id}`, {
    status,
    expectedUpdatedAt: new Date(row!.updatedAt).toISOString(),
  });
};
const timingOf = async (id: string) =>
  (await db.select().from(pilotTimings).where(eq(pilotTimings.caseId, id)))[0];
const usualCase = {
  officeId: "office-a",
  practiceId: "isee_ordinario",
  minutes: 40,
  completeAtFirst: false,
  missing: ["redditi"],
};

beforeAll(async () => {
  ({ db, close } = await createDatabase({ memory: true }));
});
afterAll(async () => close());
beforeEach(async () => {
  now = new Date("2027-01-20T10:00:00Z");
  await db.delete(events);
  await db.delete(pilotTimings);
  await db.delete(cases);
  await db.delete(rateLimits);
  await db.delete(organizations);
  for (const id of ["a", "b"]) {
    await db.insert(organizations).values({ id, name: `CAF ${id}`, kind: "caf" });
    await db.insert(offices).values({
      id: `office-${id}`,
      organizationId: id,
      slug: id,
      name: `Sportello ${id}`,
      city: "Test",
      address: "Test",
    });
  }
  for (const [id, organizationId, role] of [
    ["admin", "a", "admin"],
    ["normal", "a", "operator"],
    ["other", "b", "admin"],
  ] as const) {
    await db.insert(operators).values({
      id,
      organizationId,
      name: `PRIVATE ${id}`,
      email: `${id}@example.test`,
      passwordHash: "not-used",
      role,
    });
    const token = newToken();
    await db.insert(sessions).values({
      id,
      operatorId: id,
      tokenHash: hashToken(token),
      createdAt: now.toISOString(),
      expiresAt: "2027-02-01T11:00:00Z",
    });
    cookies[id] = `avanti_session=${token}`;
  }
  await db.insert(cases).values(caseRow("one"));
  app = createApp({
    db,
    storage: new MemoryStorage(),
    clock: () => now,
    publicUrl: "http://localhost:3000",
  });
});

it("is off by default: nothing is recorded and every route refuses, until an admin turns it on", async () => {
  const me = (await (await call("GET", "/auth/me")).json()) as Operator;
  expect(me.pilotTimings).toBe(false);
  expect((await call("POST", "/cases/one/timing", { seconds: 60 })).status).toBe(409);
  expect((await call("POST", "/pilot-timings", usualCase)).status).toBe(409);
  expect((await call("GET", "/pilot-timings")).status).toBe(409);
  expect((await setStatus("one", "closed")).status).toBe(200);
  expect(await db.select().from(pilotTimings)).toHaveLength(0);

  expect((await call("PATCH", "/settings", { pilotTimings: true })).status).toBe(403);
  expect((await enable()).status).toBe(200);
  expect(((await (await call("GET", "/auth/me")).json()) as Operator).pilotTimings).toBe(true);
  const log = await db.select().from(events).where(eq(events.type, "pilot_timings.enabled"));
  expect(log).toHaveLength(1);
});

it("adds up the time of a case, corrects it by hand and stops returning it once closed", async () => {
  await enable();
  await call("POST", "/cases/one/timing", { seconds: 300 });
  await call("POST", "/cases/one/timing", { seconds: 120 }, "admin");
  const open = (await (await call("GET", "/cases/one/timing")).json()) as CaseTiming;
  expect(open).toEqual({ seconds: 420, visible: true, final: false, completeAtFirst: null });
  await call("PUT", "/cases/one/timing", { minutes: 12 });
  expect(await timingOf("one")).toMatchObject({ seconds: 720, source: "manual", outcome: null });

  await setStatus("one", "closed");
  // The last seconds can arrive after the closure: they still count.
  await call("POST", "/cases/one/timing", { seconds: 60 });
  expect(await timingOf("one")).toMatchObject({
    seconds: 780,
    outcome: "worked",
    week: "2027-01-18",
  });
  const closed = (await (await call("GET", "/cases/one/timing")).json()) as CaseTiming;
  expect(closed).toEqual({ seconds: null, visible: true, final: false, completeAtFirst: null });
});

it("shows the time of an open case only to the operator who has it", async () => {
  await enable();
  await db.update(cases).set({ assigneeId: "normal" }).where(eq(cases.id, "one"));
  await call("POST", "/cases/one/timing", { seconds: 300 });
  const seen = async (who: string) =>
    (await (await call("GET", "/cases/one/timing", undefined, who)).json()) as CaseTiming;
  expect(await seen("normal")).toMatchObject({ seconds: 300, visible: true });
  expect(await seen("admin")).toMatchObject({ seconds: null, visible: false });
});

it("keeps no operator, no instant and no trace in the activity log", async () => {
  await enable();
  await call("POST", "/cases/one/timing", { seconds: 300 });
  await call("POST", "/pilot-timings", usualCase);
  const rows = JSON.stringify(await db.select().from(pilotTimings));
  expect(rows).not.toMatch(/normal|admin|PRIVATE|T\d{2}:/);
  const log = await db.select().from(events);
  expect(log.map((event) => event.type).filter((type) => !/settings|enabled/.test(type))).toEqual(
    [],
  );
});

it("a closed case without a time still counts, and a reopened one goes on from its time", async () => {
  // Sunday evening in Italy, then the first minutes of Monday: two different weeks.
  now = new Date("2027-01-24T22:50:00Z");
  await db.update(sessions).set({ createdAt: now.toISOString() });
  await enable();
  await setStatus("one", "closed");
  expect(await timingOf("one")).toMatchObject({
    seconds: null,
    outcome: "worked",
    week: "2027-01-18",
  });
  await call("POST", "/cases/one/timing", { seconds: 60 });
  await setStatus("one", "in_review");
  expect(await timingOf("one")).toMatchObject({ seconds: 60, outcome: null, week: null });
  await call("POST", "/cases/one/timing", { seconds: 60 });
  now = new Date("2027-01-24T23:10:00Z");
  expect((await setStatus("one", "closed")).status).toBe(200);
  expect(await timingOf("one")).toMatchObject({ seconds: 120, week: "2027-01-25" });
  expect(await db.select().from(pilotTimings)).toHaveLength(1);
});

it("a dropped case is «interrupted» unless the operator says how the appointment went", async () => {
  await enable();
  await db
    .insert(cases)
    .values(caseRow("dropped", { status: "submitted", reviewCompletedAt: null }));
  await setStatus("dropped", "closed");
  expect((await timingOf("dropped"))!.outcome).toBe("interrupted");
  const answer = { completeAtFirst: false, missing: ["veicoli", "identita", "veicoli"] };
  expect((await call("PUT", "/cases/dropped/first-visit", answer)).status).toBe(204);
  expect(await timingOf("dropped")).toMatchObject({
    outcome: "worked",
    completeAtFirst: false,
    missing: ["identita", "veicoli"],
  });
  const wrong = { completeAtFirst: true, missing: ["veicoli"] };
  expect((await call("PUT", "/cases/dropped/first-visit", wrong)).status).toBe(400);
});

it("refuses names, fiscal codes and any citizen field on a case done the usual way", async () => {
  await enable();
  for (const code of [
    "ROSSI",
    "Mario Rossi",
    "RSSMRA80A01H501U",
    "MARIO80",
    "B-12345",
    "3331234567",
  ]) {
    const response = await call("POST", "/pilot-timings", { ...usualCase, code });
    expect([code, response.status]).toEqual([code, 400]);
    const { error } = await response.json();
    expect(error.fields.code).toMatch(/niente nomi né codici fiscali/);
    expect(JSON.stringify(error)).not.toContain(code);
  }
  for (const extra of [{ name: "Mario" }, { note: "RSSMRA80A01H501U" }, { taxCode: null }])
    expect((await call("POST", "/pilot-timings", { ...usualCase, ...extra })).status).toBe(400);
  for (const minutes of [0, 601, 12.5, "40"])
    expect((await call("POST", "/pilot-timings", { ...usualCase, minutes })).status).toBe(400);
  // The database refuses it too, whoever writes.
  await expect(
    db.insert(pilotTimings).values({
      id: "x",
      organizationId: "a",
      officeId: "office-a",
      path: "abituale",
      practiceId: "isee_ordinario",
      seconds: 60,
      source: "manual",
      outcome: "worked",
      week: "2027-01-18",
      code: "ROSSI",
    }),
  ).rejects.toThrow();
  expect(await db.select().from(pilotTimings)).toHaveLength(0);
});

it("records, lists and removes usual cases inside the CAF only", async () => {
  await enable();
  const created = await call("POST", "/pilot-timings", {
    ...usualCase,
    code: "b-014",
    weeksAgo: 1,
  });
  expect(created.status).toBe(201);
  const row = await created.json();
  expect(row).toMatchObject({ code: "B-014", week: "2027-01-11", published: false });
  expect(row).not.toHaveProperty("minutes");
  expect(
    (await call("POST", "/pilot-timings", { ...usualCase, officeId: "office-b" })).status,
  ).toBe(404);
  const overview = (await (await call("GET", "/pilot-timings")).json()) as PilotTimingsOverview;
  expect(overview).toMatchObject({
    abituale: { timed: 1, answered: 1 },
    avanti: { timed: 0, untimed: 0 },
    recent: [{ id: row.id }],
  });
  expect((await call("DELETE", `/pilot-timings/${row.id}`, undefined, "other")).status).toBe(404);
  expect((await call("GET", "/cases/one/timing", undefined, "other")).status).toBe(404);
  expect((await call("DELETE", `/pilot-timings/${row.id}`)).status).toBe(204);
  expect(await db.select().from(pilotTimings)).toHaveLength(0);
});

it("erasing a case drops its open time and keeps a finished one without the case", async () => {
  await enable();
  await db.insert(cases).values(caseRow("open"));
  await call("POST", "/cases/open/timing", { seconds: 60 });
  await call("POST", "/cases/one/timing", { seconds: 60 });
  await setStatus("one", "closed");
  for (const id of ["open", "one"]) {
    const [row] = await db.select().from(cases).where(eq(cases.id, id));
    await db.transaction((tx) => eraseCase(tx, row!, now, "admin"));
  }
  const left = await db.select().from(pilotTimings);
  expect(left).toHaveLength(1);
  expect(left[0]).toMatchObject({ caseId: null, outcome: "worked", seconds: 60 });
  // A year later the retention job removes it, with the whole of its month.
  await purgeRetainedCases({ db }, new Date("2028-01-28T10:00:00Z"));
  expect(await db.select().from(pilotTimings)).toHaveLength(1);
  await purgeRetainedCases({ db }, new Date("2028-02-02T10:00:00Z"));
  expect(await db.select().from(pilotTimings)).toHaveLength(0);
});

const usualRows = (id: string, week: string, minutes: number[]) =>
  minutes.map((value, i) => ({
    id: `${id}-${i}`,
    organizationId: "a",
    officeId: "office-a",
    path: "abituale" as const,
    practiceId: "isee_ordinario" as const,
    seconds: value * 60,
    source: "manual" as const,
    outcome: "worked" as const,
    week,
    code: "B-014",
  }));
const register = "/reports/pilot/register?from=2027-01-01&to=2027-02-28";
const read = async (path: string) => {
  const response = await call("GET", path, undefined, "admin");
  expect(response.status).toBe(200);
  return response.text();
};
/** The same report asked twice differs only by the instant it was generated. */
const january = async () => {
  const text = await read("/reports/pilot?from=2027-01-01&to=2027-01-31");
  return (JSON.parse(text) as PilotReport).timings;
};

it("refuses adjacent windows: neither the report nor the register takes part of a month", async () => {
  await enable();
  for (const base of ["/reports/pilot", "/reports/pilot/register"])
    for (const period of [
      "from=2027-01-01&to=2027-01-30",
      "from=2027-01-02&to=2027-01-31",
      "from=2027-01-11&to=2027-01-11",
      "from=2027-01-11&to=2027-01-17",
    ])
      expect((await call("GET", `${base}?${period}`, undefined, "admin")).status).toBe(400);
  expect((await call("GET", register)).status).toBe(403);
  expect((await call("GET", `${register}&office=office-a`, undefined, "admin")).status).toBe(400);
});

it("publishes a month at once and never changes it: asking every day gives no single case", async () => {
  await enable();
  await db.insert(pilotTimings).values(usualRows("jan", "2027-01-11", [20, 30, 40, 50, 60]));
  await call("POST", "/cases/one/timing", { seconds: 1234 });
  await setStatus("one", "closed");
  await db.insert(cases).values([caseRow("late"), caseRow("untimed")]);
  await setStatus("untimed", "closed");

  // The month is not closed: whatever is recorded, the report says nothing of it.
  const running = await january();
  expect(running).toMatchObject({ months: [], next: { month: "2027-01", from: "2027-02-08" } });
  expect(running.total.abituale.minutes.sample).toBe(0);
  expect((await read(register)).trim().split("\r\n")).toHaveLength(1);

  now = new Date("2027-02-08T10:00:00Z");
  await db.update(sessions).set({ createdAt: now.toISOString(), expiresAt: "2027-02-08T10:30Z" });
  const published = await january();
  expect(published.total.abituale.minutes).toMatchObject({ sample: 5, median: 40 });
  // One case with Avanti: fewer than five, in no figure.
  expect(published).toMatchObject({ withheld: true });
  expect(published.total.avanti.minutes).toMatchObject({ sample: null, median: null });

  // Everything that could move one case out of the month, or change it, is refused or ignored.
  expect((await call("PUT", "/cases/one/timing", { minutes: 1 })).status).toBe(409);
  expect((await call("POST", "/cases/one/timing", { seconds: 60 })).status).toBe(409);
  expect((await call("PUT", "/cases/untimed/timing", { minutes: 9 })).status).toBe(409);
  expect(
    (await call("PUT", "/cases/one/first-visit", { completeAtFirst: true, missing: [] })).status,
  ).toBe(409);
  expect((await call("DELETE", "/pilot-timings/jan-0")).status).toBe(409);
  const before = await timingOf("one");
  expect((await setStatus("one", "in_review")).status).toBe(200);
  expect(await timingOf("one")).toEqual(before);
  const reopened = (await (await call("GET", "/cases/one/timing")).json()) as CaseTiming;
  expect(reopened).toMatchObject({ seconds: null, final: true });
  expect((await setStatus("one", "closed")).status).toBe(200);
  expect(await timingOf("one")).toEqual(before);
  const [row] = await db.select().from(cases).where(eq(cases.id, "one"));
  await db.transaction((tx) => eraseCase(tx, row!, now, "admin"));
  expect(await january()).toEqual(published);
});

it("the register and the report hold no case, no code and no person", async () => {
  await enable();
  await db
    .insert(pilotTimings)
    .values([
      ...usualRows("a", "2027-01-11", [20, 30, 40, 50, 60]),
      ...usualRows("b", "2027-02-08", [21, 33, 47]),
    ]);
  now = new Date("2027-03-08T10:00:00Z");
  await db.update(sessions).set({ createdAt: now.toISOString(), expiresAt: "2027-03-08T10:30Z" });
  const csv = await read(register);
  expect(csv.trim().split("\r\n").slice(1)).toEqual([
    '"2027-01","Sportello a","Percorso abituale","5","40,0","30,0","50,0","0",""',
  ]);
  for (const format of ["json", "csv"])
    expect(await read(`/reports/pilot?from=2027-01-01&to=2027-02-28&format=${format}`)).not.toMatch(
      /B-014|PRIVATE|AV-one|2027-01-11/,
    );
  await read("/reports/pilot?from=2027-01-01&to=2027-02-28&format=pdf");
  const list = JSON.stringify(await (await call("GET", "/pilot-timings")).json());
  expect(list).not.toMatch(/minutes|seconds/);
});

it("turning the register off keeps what was measured and closes what was open", async () => {
  await enable();
  await call("POST", "/cases/one/timing", { seconds: 60 });
  await enable(false);
  expect((await call("POST", "/cases/one/timing", { seconds: 60 })).status).toBe(409);
  await setStatus("one", "closed");
  expect(await timingOf("one")).toMatchObject({ seconds: 60, outcome: "worked" });
  const [stored] = await db.select().from(settings).where(eq(settings.organizationId, "a"));
  expect(stored!.pilotTimings).toBe(false);
});
