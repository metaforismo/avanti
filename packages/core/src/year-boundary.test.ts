import { describe, expect, it } from "vitest";
import { Language, type PracticeId } from "@avanti/contracts";
import { referenceYearFor } from "./catalog";
import { evaluateDossier, isReminderFinding } from "./evaluation";
import { requirementText } from "./requirements";

// Europe/Rome is UTC+1 in winter: 23:00Z on 31 December is already 1 January in Italy.
const lastMinute2026 = new Date("2026-12-31T22:59:00Z");
const firstMinute2027 = new Date("2026-12-31T23:00:00Z");

function findings(practiceId: PracticeId, now: Date, answers = {}, language: Language = "it") {
  return evaluateDossier({
    practiceId,
    answers,
    household: [],
    checklist: [],
    documents: [],
    language,
    now,
  }).findings;
}

describe("DSU prepared before its year starts", () => {
  it("warns on 31 December in Rome that a DSU signed now uses the data of two years earlier", () => {
    const early = findings("isee_ordinario", lastMinute2026).find(
      (f) => f.code === "practice.isee_before_year",
    );
    expect(early?.severity).toBe("warning");
    expect(early?.message).toContain("DSU 2027");
    expect(early?.message).toContain("redditi e patrimoni del 2024");
    expect(early?.message).toContain("31 dicembre 2026");
    expect(early?.operatorMessage).toContain("patrimoni al 31/12/2024");
    expect(early?.operatorMessage).toContain("scade il 31/12/2026");
  });

  it("stops warning at midnight in Rome, while it is still 31 December in UTC", () => {
    const codes = findings("isee_ordinario", firstMinute2027).map((f) => f.code);
    expect(codes).not.toContain("practice.isee_before_year");
    expect(codes).toContain("practice.provisional_year");
    expect(codes).not.toContain("practice.outdated_catalog");
  });

  it("uses the clock it is given, never the machine date", () => {
    const codes = findings("isee_ordinario", new Date("2025-06-15T10:00:00Z")).map((f) => f.code);
    expect(codes).toContain("practice.isee_before_year");
    const early = findings("isee_ordinario", new Date("2025-06-15T10:00:00Z")).find(
      (f) => f.code === "practice.isee_before_year",
    );
    expect(early?.message).toContain("redditi e patrimoni del 2023");
  });

  it("tells a 730 prepared in December that the tax year is not over", () => {
    const early = findings("modello_730", lastMinute2026).find(
      (f) => f.code === "practice.tax_before_year",
    );
    expect(early?.message).toContain("730/2027 con i redditi 2026");
    expect(early?.message).toContain("31 dicembre 2026");
    expect(findings("modello_730", firstMinute2027).map((f) => f.code)).not.toContain(
      "practice.tax_before_year",
    );
  });

  it("does not raise the boundary warnings for practices without a declaration year", () => {
    for (const practiceId of ["assegno_unico", "permesso_soggiorno"] as const)
      expect(findings(practiceId, lastMinute2026).some((f) => isReminderFinding(f.code))).toBe(
        false,
      );
  });

  it("fills every placeholder in every language", () => {
    for (const language of Language.options)
      for (const practiceId of ["isee_ordinario", "modello_730"] as const)
        for (const finding of findings(
          practiceId,
          lastMinute2026,
          { mortgage_review: true },
          language,
        )) {
          expect(finding.message).not.toMatch(/\{\w+\}/);
          expect(finding.operatorMessage).not.toMatch(/\{\w+\}/);
        }
  });

  it("treats the boundary warnings as reminders, not as case inconsistencies", () => {
    expect(isReminderFinding("practice.isee_before_year")).toBe(true);
    expect(isReminderFinding("practice.tax_before_year:case")).toBe(true);
    expect(isReminderFinding("practice.provisional_year:case")).toBe(true);
    expect(isReminderFinding("practice.household_review:case")).toBe(false);
    expect(isReminderFinding("practice.provisional_years")).toBe(false);
  });
});

describe("years written in the findings follow the practice year", () => {
  it("asks for the mortgage on 31 December of the second year before the DSU", () => {
    const at = (practice_year: number) =>
      findings(
        "isee_ordinario",
        new Date(`${practice_year}-01-10T10:00:00Z`),
        { practice_year, mortgage_review: true },
        "en",
      ).find((f) => f.code === "practice.mortgage_review");
    expect(at(2027)?.message).toContain("31 December 2025");
    expect(at(2027)?.operatorMessage).toContain("31/12/2025");
    expect(at(2028)?.operatorMessage).toContain("31/12/2026");
  });

  it("names the practice year in the provisional-rules reminder", () => {
    const reminder = findings("isee_ordinario", firstMinute2027, { practice_year: 2028 }).find(
      (f) => f.code === "practice.provisional_year",
    );
    expect(reminder?.message).toContain("2028");
    expect(reminder?.operatorMessage).toContain("istruzioni 2028");
  });
});

describe("reference years by practice (second year before the DSU, previous year for the 730)", () => {
  it.each([
    ["isee_ordinario", 2027, 2025],
    ["isee_ordinario", 2028, 2026],
    ["modello_730", 2027, 2026],
    ["modello_730", 2028, 2027],
  ] as const)("%s %i → %i", (practiceId, practice_year, expected) => {
    expect(referenceYearFor(practiceId, { practice_year })).toBe(expected);
  });

  it("has no reference year for practices that are not annual", () => {
    expect(referenceYearFor("assegno_unico", { practice_year: 2027 })).toBeNull();
    expect(referenceYearFor("permesso_soggiorno", {})).toBeNull();
  });

  it("dates balances and mortgages at 31 December of the reference year", () => {
    expect(requirementText("account_balance", "it", 2025).title).toBe(
      "Saldo al 31/12/2025 e dati del rapporto",
    );
    expect(requirementText("mortgage", "it", 2025).title).toBe(
      "Capitale residuo mutuo al 31/12/2025",
    );
    expect(requirementText("vehicle", "it", 2025).title).not.toMatch(/2025/);
    expect(requirementText("rent", "it", 2025).title).not.toMatch(/2025/);
  });
});
