import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CitizenCase,
  ConversationState,
  IntakeTurnResponse,
  StartIntakeResponse,
  type Language,
} from "@avanti/contracts";
import { createDatabase, offices, organizations, type Database } from "@avanti/db";
import { createApp } from "./app";
import { GatewayIntelligence } from "./ai";
import { MemoryStorage } from "./storage";

/**
 * P1 and P5 of the December review, over HTTP and without AI keys: what the citizen told in the
 * first story survives a practice chosen with the buttons, and the relatives told there fill the
 * household list once the household size is confirmed.
 */
const now = new Date("2027-01-12T10:00:00Z");
describe("the citizen's story is kept", () => {
  let db: Database;
  let close: () => Promise<void>;
  beforeAll(async () => {
    const resource = await createDatabase({ memory: true });
    db = resource.db;
    close = resource.close;
    await db.insert(organizations).values({ id: "org-story", name: "CAF Esempio", kind: "caf" });
    await db.insert(offices).values({
      id: "office-story",
      organizationId: "org-story",
      slug: "story",
      name: "Sede Esempio",
      address: "Via Esempio",
      city: "Milano",
    });
  }, 20_000);
  afterAll(async () => close?.());

  function harness() {
    const records: unknown[] = [];
    const app = createApp({
      db,
      ai: new GatewayIntelligence(),
      storage: new MemoryStorage(),
      clock: () => new Date(now),
      logger: (record) => records.push(record),
      errorLogger: (record) => records.push(record),
    });
    const post = (path: string, input: unknown) =>
      app.request(path, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "http://localhost:3400" },
        body: JSON.stringify(input),
      });
    const start = async (language: Language = "it") =>
      StartIntakeResponse.parse(
        await (
          await post("/api/intake", { officeSlug: "story", language, privacyAccepted: true })
        ).json(),
      );
    const turn = async (token: string, input: unknown) => {
      const response = await post(`/api/c/${token}/turn`, input);
      expect(response.status).toBe(200);
      return IntakeTurnResponse.parse(await response.json());
    };
    const confirm = async (token: string, accept: string[], reject: string[] = []) => {
      const response = await post(`/api/c/${token}/conversation/confirm`, {
        accept: accept.map((proposalId) => ({ proposalId })),
        reject,
      });
      expect(response.status).toBe(200);
      return ConversationState.parse(await response.json());
    };
    const view = async (token: string) =>
      CitizenCase.parse(await (await app.request(`/api/c/${token}`)).json());
    return { start, turn, confirm, view, records };
  }

  it("«ISEE per l'assegno unico» starts the ISEE with the whole story to confirm", async () => {
    const { start, turn, confirm, view, records } = harness();
    const intake = await start();
    const story =
      "Devo fare l'ISEE per l'assegno unico e la mensa. Vivo con mia moglie e i nostri due figli, ho un conto Intesa e una Postepay, siamo in affitto e abbiamo una macchina.";
    const told = await turn(intake.token, { type: "text", text: story });
    expect(told.practice?.id).toBe("isee_ordinario");
    const proposals = told.conversation!.proposals;
    expect(Object.fromEntries(proposals.map((p) => [p.questionId, p.value]))).toEqual({
      household_count: 4,
      housing: "rent",
      accounts_count: 2,
      account_bank_0: "Intesa Sanpaolo",
      account_type_0: "deposit",
      account_bank_1: "Postepay",
      vehicles_count: 1,
    });
    const state = await confirm(
      intake.token,
      proposals.map((p) => p.id),
    );
    expect(state.proposals).toEqual([]);
    // The household list comes next, with the roles told in the story.
    expect(state.ask[0]?.id).toBe("members");
    const answers = (await view(intake.token)).answers;
    expect(answers.household_roles).toEqual(["richiedente", "coniuge", "figlio", "figlio"]);
    expect(answers.account_type_1).toBe("deposit");
    expect(JSON.stringify(records)).not.toContain("Intesa");
    expect(JSON.stringify(records)).not.toContain("moglie");
  });

  it.each([
    ["it", "Vivo con mia moglie e i nostri due figli. Devo fare ISEE e assegno unico"],
    ["ar", "أعيش مع زوجي وطفلين. أحتاج ISEE وإعانة الأطفال"],
    ["bn", "আমি স্বামী ও দুই সন্তানের সাথে থাকি। ISEE আর সন্তানের ভাতা দরকার"],
  ] as const)(
    "in %s a choice made with the buttons reads the story again: %s",
    async (language, story) => {
      const { start, turn, confirm, view } = harness();
      const intake = await start(language);
      const unclear = await turn(intake.token, { type: "text", text: story });
      expect(unclear.practice).toBeNull();
      expect(unclear.conversation?.proposals ?? []).toEqual([]);
      const chosen = await turn(intake.token, {
        type: "choose_practice",
        practiceId: "isee_ordinario",
      });
      const proposals = chosen.conversation!.proposals;
      expect(proposals.find((p) => p.questionId === "household_count")?.value).toBe(4);
      expect(chosen.messages.at(-1)?.role).toBe("assistant");
      // No question already told is asked while the card waits.
      const state = await confirm(
        intake.token,
        proposals.map((p) => p.id),
      );
      expect(state.ask[0]?.id).toBe("members");
      const { answers } = await view(intake.token);
      expect(answers.household_count).toBe(4);
      expect(answers.household_roles).toEqual(["richiedente", "coniuge", "figlio", "figlio"]);
    },
  );

  it("a household size the citizen drops leaves the household list empty", async () => {
    const { start, turn, confirm } = harness();
    const intake = await start();
    const told = await turn(intake.token, {
      type: "text",
      text: "Devo fare l'ISEE, vivo con mia moglie e i nostri due figli",
    });
    const count = told.conversation!.proposals.find((p) => p.questionId === "household_count")!;
    const state = await confirm(intake.token, [], [count.id]);
    expect(state.ask[0]?.id).toBe("household_count");
    const answered = await turn(intake.token, {
      type: "answer",
      questionId: "household_count",
      value: 4,
    });
    expect(answered.answers.household_roles).toBeUndefined();
  });

  it("a size changed to fewer people than the told relatives keeps no roles", async () => {
    const { start, turn } = harness();
    const intake = await start();
    const told = await turn(intake.token, {
      type: "text",
      text: "Devo fare l'ISEE, vivo con mia moglie e i nostri due figli",
    });
    const count = told.conversation!.proposals.find((p) => p.questionId === "household_count")!;
    const response = await harnessConfirmWithValue(intake.token, count.id, 3);
    expect(response.answers?.household_roles).toBeUndefined();
  });

  it("a bank whose accounts were dropped is left out, not refused", async () => {
    const { start, turn, confirm } = harness();
    const intake = await start();
    const told = await turn(intake.token, {
      type: "text",
      text: "Devo fare l'ISEE, ho un conto Intesa",
    });
    const byId = Object.fromEntries(told.conversation!.proposals.map((p) => [p.questionId, p.id]));
    expect(Object.keys(byId)).toEqual(
      expect.arrayContaining(["accounts_count", "account_bank_0", "account_type_0"]),
    );
    const state = await confirm(
      intake.token,
      [byId.account_bank_0!, byId.account_type_0!],
      [byId.accounts_count!],
    );
    expect(state.proposals).toEqual([]);
  });

  async function harnessConfirmWithValue(token: string, proposalId: string, value: number) {
    const app = createApp({
      db,
      ai: new GatewayIntelligence(),
      storage: new MemoryStorage(),
      clock: () => new Date(now),
    });
    const response = await app.request(`/api/c/${token}/conversation/confirm`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "http://localhost:3400" },
      body: JSON.stringify({ accept: [{ proposalId, value }], reject: [] }),
    });
    expect(response.status).toBe(200);
    const view = await app.request(`/api/c/${token}`);
    return (await view.json()) as { answers?: Record<string, unknown> };
  }
});
