import { describe, expect, it } from "vitest";
import type { CaseDossier, ChecklistItem, Finding } from "@avanti/contracts";
import { readyGate, readyGateSentence } from "./ready-gate";

const item = (status: ChecklistItem["status"], required = true) =>
  ({ id: status + required, status, required }) as ChecklistItem;
const finding = (code: string, severity: Finding["severity"]) =>
  ({ id: code, code, severity }) as Finding;
const dossier = (
  checklist: ChecklistItem[],
  findings: Finding[] = [],
  practice: CaseDossier["practice"] = { id: "isee_ordinario" } as CaseDossier["practice"],
) => ({ checklist, findings, practice });

describe("readyGate", () => {
  it("lets a case through only when every required item is verified or not needed", () => {
    expect(readyGate(dossier([item("verified"), item("waived"), item("missing", false)])).ok).toBe(
      true,
    );
  });

  it("refuses an uploaded but unchecked document, as the server does", () => {
    const gate = readyGate(dossier([item("verified"), item("uploaded"), item("issue")]));
    expect(gate).toMatchObject({ ok: false, missing: 0, toCheck: 2 });
    expect(readyGateSentence(gate)).toBe("2 documenti obbligatori sono da verificare.");
  });

  it("counts a missing document once, not again as its finding", () => {
    const gate = readyGate(
      dossier(
        [item("missing"), item("rejected")],
        [finding("checklist.missing", "blocker"), finding("document.wrong_year", "blocker")],
      ),
    );
    expect(gate).toMatchObject({ ok: false, missing: 1, toCheck: 1, blockers: 1 });
    expect(readyGateSentence(gate)).toBe(
      "Manca 1 documento obbligatorio, 1 documento obbligatorio è da verificare e c’è 1 problema bloccante.",
    );
  });

  it("refuses a case whose practice is not identified, and ignores warnings", () => {
    const gate = readyGate(dossier([], [finding("document.expiring", "warning")], null));
    expect(gate).toMatchObject({ ok: false, unclassified: true, blockers: 0 });
    expect(readyGate(dossier([], [finding("document.expiring", "warning")])).ok).toBe(true);
  });
});
