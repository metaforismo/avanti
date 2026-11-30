import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { CaseListResponse } from "@avanti/contracts";
import {
  cases,
  createDatabase,
  offices,
  operators,
  organizations,
  rateLimits,
  sessions,
  type Database,
} from "@avanti/db";
import { createApp } from "./app";
import { searchWords } from "./operator";
import { hashToken } from "./security";
import { MemoryStorage } from "./storage";

const now = new Date("2027-01-19T15:00:00.000Z");
const token = "s".repeat(43);

let db: Database;
let close: () => Promise<void>;
beforeAll(async () => {
  ({ db, close } = await createDatabase({ memory: true }));
});
afterAll(async () => close());

beforeEach(async () => {
  await db.delete(organizations);
  await db.delete(rateLimits);
  await db.insert(organizations).values({ id: "org", name: "CAF", kind: "caf" });
  await db.insert(offices).values({
    id: "office",
    organizationId: "org",
    name: "Sede",
    slug: "sede",
    address: "Via",
    city: "Roma",
  });
  await db.insert(operators).values({
    id: "op",
    organizationId: "org",
    name: "Operatore",
    email: "op@example.test",
    passwordHash: "unused",
    role: "operator",
    active: true,
  });
  await db.insert(sessions).values({
    id: "op-session",
    operatorId: "op",
    tokenHash: hashToken(token),
    createdAt: now.toISOString(),
    expiresAt: "2027-01-19T20:00:00.000Z",
  });
  const row = (id: string, firstName: string, lastName: string) => ({
    id,
    organizationId: "org",
    officeId: "office",
    reference: `AV-2027-00000${id}`,
    tokenHash: hashToken(id),
    language: "it" as const,
    practiceId: "isee_ordinario" as const,
    status: "submitted" as const,
    contact: { firstName, lastName },
    createdAt: "2027-01-10T09:00:00.000Z",
    updatedAt: "2027-01-18T09:00:00.000Z",
    submittedAt: "2027-01-18T09:00:00.000Z",
    expiresAt: "2027-04-01T00:00:00.000Z",
  });
  await db
    .insert(cases)
    .values([
      row("1", "Ermenegildo", "Zappacosta"),
      row("2", "Ermenegildo", "Rossi"),
      row("3", "Maria", "De Luca"),
    ]);
});

async function search(q: string) {
  const app = createApp({ db, storage: new MemoryStorage(), clock: () => now });
  const response = await app.request(`/api/cases?q=${encodeURIComponent(q)}`, {
    headers: { Cookie: `avanti_session=${token}` },
  });
  expect(response.status).toBe(200);
  return CaseListResponse.parse(await response.json()).items.map((item) => item.id);
}

describe("GET /cases?q=", () => {
  it("finds a case whichever order the name is written in", async () => {
    expect(await search("Zappacosta Ermenegildo")).toEqual(["1"]);
    expect(await search("ermenegildo zappacosta")).toEqual(["1"]);
    expect(await search("Ermenegildo")).toEqual(expect.arrayContaining(["1", "2"]));
  });

  it("ignores extra spaces and needs every word", async () => {
    expect(await search("Zappacosta   Ermenegildo ")).toEqual(["1"]);
    expect(await search("Zappacosta Maria")).toEqual([]);
  });

  it("still matches a surname made of two words and the reference", async () => {
    expect(await search("Luca De Maria")).toEqual(["3"]);
    expect(await search("AV-2027-000002")).toEqual(["2"]);
    expect(await search("Rossi AV-2027-000002")).toEqual(["2"]);
  });
});

describe("searchWords", () => {
  it("splits on any space and keeps at most eight words", () => {
    expect(searchWords("  a\tb  c ")).toEqual(["a", "b", "c"]);
    expect(searchWords(undefined)).toEqual([]);
    expect(searchWords("1 2 3 4 5 6 7 8 9 10")).toHaveLength(8);
  });
});
