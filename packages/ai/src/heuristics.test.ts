import { expect, it } from "vitest";
import { heuristicAnalysis } from "./heuristics";
import { documentAnalysisPrompt } from "./prompts/documents";

const isee = ["income", "account_balance", "account_average", "investment", "property"];

it.each([
  // The CU and the tax return are named after the year they are filed: data of the year before.
  ["CU 2026.pdf", "income", 2025],
  ["730_2026.pdf", "income", 2025],
  ["redditi 2025.pdf", "income", 2025],
  ["saldo 2025.pdf", "account_balance", 2025],
  // A bank certificate «per ISEE 2027» carries 2025 data: the name alone cannot tell the year.
  ["saldo isee 2027.pdf", "account_balance", null],
  ["giacenza_media_ISEE_2027.pdf", "account_average", null],
  ["DSU-2027-giacenza.pdf", "account_average", null],
  ["IMG_20250914.jpg", null, null],
] as const)("%s → %s, year %s", (fileName, requirement, year) => {
  const analysis = heuristicAnalysis(fileName, isee);
  expect(analysis.detectedRequirementId).toBe(requirement);
  expect(analysis.referenceYear).toBe(year);
});

it.each([
  // One certificate per account: whatever value the name mentions, it is that sheet.
  ["saldo 2025.pdf", "bank_certificate"],
  ["giacenza media.pdf", "bank_certificate"],
  ["certificazione isee poste.pdf", "bank_certificate"],
  ["certificazione unica.pdf", "income"],
  ["Carta d'identità.jpg", "identity"],
  // A savings book is not a vehicle's papers.
  ["libretto postale.jpg", null],
  ["libretto di circolazione.jpg", "vehicle"],
] as const)("%s → %s with the single certificate", (fileName, requirement) => {
  expect(
    heuristicAnalysis(fileName, ["identity", "income", "vehicle", "bank_certificate"])
      .detectedRequirementId,
  ).toBe(requirement);
});

it("asks the model for the data year, not the CU or DSU year in the title", () => {
  const prompt = documentAnalysisPrompt();
  expect(prompt).toContain('a "CU 2026" certifies 2025 income');
  expect(prompt).toContain("not the ISEE or DSU year printed in the title");
});
