import { describe, expect, it } from "vitest";
import type { ChecklistItem, DocumentSummary } from "@avanti/contracts";
import { documentReading, readingCounts } from "./readings";

const doc = (id: string, item: string | null, extra: Partial<DocumentSummary> = {}) =>
  ({
    id,
    checklistItemId: item,
    analysis: { detectedLabel: "Documento d’identità" },
    rejectedAt: null,
    ...extra,
  }) as DocumentSummary;
const item = (id: string, status: ChecklistItem["status"]) => ({ id, status }) as ChecklistItem;

describe("readings", () => {
  it("highlights what Avanti read until a person verifies it", () => {
    expect(documentReading(doc("d", "i"), item("i", "uploaded"))).toBe("pending");
    expect(documentReading(doc("d", "i"), item("i", "issue"))).toBe("pending");
    expect(documentReading(doc("d", null), undefined)).toBe("pending");
    expect(documentReading(doc("d", "i"), item("i", "verified"))).toBe("confirmed");
  });

  it("leaves out what Avanti did not read and what a person turned down", () => {
    expect(documentReading(doc("d", "i", { analysis: null }), item("i", "uploaded"))).toBeNull();
    expect(
      documentReading(doc("d", "i", { rejectedAt: "2027-01-01T00:00:00Z" }), item("i", "verified")),
    ).toBeNull();
    expect(documentReading(doc("d", "i"), item("i", "rejected"))).toBeNull();
    expect(documentReading(doc("d", "i"), item("i", "waived"))).toBeNull();
  });

  it("counts read and confirmed documents exactly", () => {
    expect(
      readingCounts({
        documents: [
          doc("a", "1"),
          doc("b", "2"),
          doc("c", "2"),
          doc("d", "3", { analysis: null }),
          doc("e", "4"),
        ],
        checklist: [
          item("1", "verified"),
          item("2", "uploaded"),
          item("3", "uploaded"),
          item("4", "rejected"),
        ],
      }),
    ).toEqual({ read: 3, confirmed: 1 });
  });
});
