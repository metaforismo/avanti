import { describe, expect, it } from "vitest";
import type { AnswerValue, DocumentSummary, Member } from "@avanti/contracts";
import {
  CATALOG_VERSION,
  buildChecklist,
  buildDsuSheet,
  evaluateDossier,
  getQuestions,
  newCaseAnswers,
  readableRequirements,
  samePaper,
} from "./index";

const household: Member[] = [
  { id: "m1", role: "richiedente", firstName: "Maria", lastName: "Rossi", birthYear: 1985 },
];
const answers: Record<string, AnswerValue> = {
  members: household,
  household_count: 1,
  accounts_count: 2,
  account_type_0: "deposit",
  account_bank_0: "UniCredit",
  account_owner_0: "m1",
  account_type_1: "other",
  account_bank_1: "Poste",
  account_owner_1: "m1",
  properties_count: 0,
  vehicles_count: 0,
  housing: "hosted",
};
const now = new Date("2027-01-12T10:00:00Z");
const bank = (input: Record<string, AnswerValue>) =>
  buildChecklist("isee_ordinario", input, household, "it").filter(
    (item) => item.group === "patrimonio_mobiliare",
  );
const document = (checklistItemId: string, detected: string): DocumentSummary => ({
  id: "d1",
  fileName: "attestazione.pdf",
  mimeType: "application/pdf",
  sizeBytes: 100,
  pages: 1,
  uploadedAt: now.toISOString(),
  checklistItemId,
  memberId: "m1",
  status: "analyzed",
  analysis: {
    engine: "ai",
    detectedRequirementId: detected,
    detectedLabel: null,
    confidence: 0.95,
    ownerName: "Maria Rossi",
    referenceYear: 2025,
    expiresOn: null,
    legible: true,
    pagesComplete: true,
    findings: [],
  },
  reuse: null,
  citizenKeptAt: null,
  rejectedAt: null,
  citizenCheck: { status: "ok", messages: [] },
});

describe("one certificate per account (P12)", () => {
  it("asks a new case one paper per account, whatever the account type", () => {
    const items = bank({ ...answers, ...newCaseAnswers() });
    expect(items.map((item) => item.id)).toEqual([
      "bank_certificate:account_0_m1",
      "bank_certificate:account_1_m1",
    ]);
    expect(items[0]!.title).toBe(
      "Attestazione della banca o delle Poste per l’ISEE, dati 2025 · UniCredit",
    );
  });

  it("keeps item ids within the contract's 64 characters with a generated member id", () => {
    const id = "123e4567-e89b-42d3-a456-426614174000";
    const items = buildChecklist(
      "isee_ordinario",
      { ...answers, ...newCaseAnswers(), accounts_count: 20, account_owner_19: id },
      [{ ...household[0]!, id }],
      "it",
    );
    expect(Math.max(...items.map((item) => item.id.length))).toBeLessThanOrEqual(64);
    expect(items.some((item) => item.id.endsWith(`account_19_${id}`))).toBe(true);
  });

  it("leaves a dossier opened with the older catalog exactly as it was", () => {
    expect(bank(answers).map((item) => item.id)).toEqual([
      "account_balance:account_0_m1",
      "account_average:account_0_m1",
      "account_balance:account_1_m1",
    ]);
    expect(newCaseAnswers(2028)).toEqual({ catalog_version: CATALOG_VERSION, practice_year: 2028 });
  });

  it.each([
    ["new", newCaseAnswers(), "bank_certificate", "bank_certificate"],
    ["old", {}, "account_balance", "account_average"],
  ] as const)(
    "points both DSU fields to a paper of the %s shape",
    (_, version, balance, average) => {
      const input = { ...answers, ...version };
      const checklist = buildChecklist("isee_ordinario", input, household, "it").map((item) => ({
        ...item,
        status: "verified" as const,
        documentIds: item.group === "patrimonio_mobiliare" ? [`doc-${item.id}`] : [],
      }));
      const documents = checklist.flatMap((item) =>
        item.documentIds.map((id) => ({ ...document(item.id, item.requirementId), id })),
      );
      const sheet = buildDsuSheet("isee_ordinario", input, household, checklist, documents)!;
      const rows = sheet.sections.find((section) => section.instanceId === "account_0")!.rows;
      const source = (label: string) => rows.find((row) => row.label === label)!.source;
      expect(source("Saldo al 31 dicembre")).toMatchObject({
        checklistItemId: `${balance}:account_0_m1`,
      });
      expect(source("Giacenza media")).toMatchObject({
        checklistItemId: `${average}:account_0_m1`,
      });
    },
  );

  it("does not flag a certificate read as «saldo» or «giacenza» on the single item", () => {
    const input = { ...answers, ...newCaseAnswers() };
    const checklist = buildChecklist("isee_ordinario", input, household, "it");
    const codes = (detected: string) =>
      evaluateDossier({
        practiceId: "isee_ordinario",
        answers: input,
        household,
        checklist,
        documents: [document("bank_certificate:account_0_m1", detected)],
        language: "it",
        now,
      })
        .findings.filter((finding) => finding.documentId)
        .map((finding) => finding.code);
    for (const detected of ["account_balance", "account_average", "bank_certificate"])
      expect(codes(detected)).not.toContain("document.other_practice");
    expect(codes("income")).toContain("document.other_practice");
  });

  it("keeps balance and average apart for the older cases, and never offers both names", () => {
    expect(samePaper("account_balance", "account_average")).toBe(false);
    expect(samePaper(null, null)).toBe(false);
    expect(readableRequirements(true)).not.toContain("account_balance");
    expect(readableRequirements(false)).not.toContain("bank_certificate");
  });
});

describe("recent loss of income (P16)", () => {
  const evaluate = (input: Record<string, AnswerValue>) =>
    evaluateDossier({
      practiceId: "isee_ordinario",
      answers: input,
      household,
      checklist: buildChecklist("isee_ordinario", input, household, "it"),
      documents: [],
      language: "it",
      now,
    }).findings;

  it("is the last question of a new case and never reopens an older one", () => {
    const ids = (input: Record<string, AnswerValue>) =>
      getQuestions("isee_ordinario", input, "it").map((question) => question.id);
    expect(ids({ ...answers, ...newCaseAnswers() }).at(-1)).toBe("recent_income_drop");
    expect(ids(answers)).not.toContain("recent_income_drop");
  });

  it("adds an informational note for the desk and no paper for the citizen", () => {
    const input = { ...answers, ...newCaseAnswers() };
    const yes = { ...input, recent_income_drop: true };
    const note = evaluate(yes).find((finding) => finding.code === "practice.current_isee")!;
    expect(note.severity).toBe("info");
    expect(note.operatorMessage).toContain("istruzioni DSU");
    // Thresholds can change every year: the note sends to the source instead of copying them.
    expect(note.operatorMessage).not.toMatch(/%|\bmesi\b/);
    expect(buildChecklist("isee_ordinario", yes, household, "it")).toEqual(
      buildChecklist("isee_ordinario", input, household, "it"),
    );
    expect(
      evaluate({ ...input, recent_income_drop: false }).some(
        (finding) => finding.code === "practice.current_isee",
      ),
    ).toBe(false);
  });
});
