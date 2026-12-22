import type { ChecklistItem, DocumentSummary } from "@avanti/contracts";
import { describe, expect, it } from "vitest";
import { emptyDraft, memberDrafts, membersFrom, suggestedItem } from "./desk";

const item = (id: string, requirementId: string, status = "missing") =>
  ({ id, requirementId, status }) as ChecklistItem;
const doc = (detectedRequirementId: string | null, rejectedAt: string | null = null) =>
  ({ analysis: { detectedRequirementId }, rejectedAt }) as DocumentSummary;

describe("where a file without a place belongs", () => {
  it("proposes the only item of the recognised type", () => {
    const checklist = [item("id-1", "identity"), item("cu-1", "cu")];
    expect(suggestedItem(doc("cu"), { checklist })?.id).toBe("cu-1");
    expect(suggestedItem(doc(null), { checklist })).toBeNull();
    expect(suggestedItem(doc("cu", "2027-01-04T09:00:00Z"), { checklist })).toBeNull();
  });
  it("does not guess between two people, unless only one still waits for it", () => {
    const both = [item("cu-1", "cu"), item("cu-2", "cu")];
    expect(suggestedItem(doc("cu"), { checklist: both })).toBeNull();
    const one = [item("cu-1", "cu", "verified"), item("cu-2", "cu")];
    expect(suggestedItem(doc("cu"), { checklist: one })?.id).toBe("cu-2");
  });
});

describe("the household typed at the desk", () => {
  const stored = [
    {
      id: "a",
      role: "richiedente" as const,
      firstName: "Mario",
      birthYear: 1980,
      birthDate: "1980-05-01",
      taxCode: "RSSMRA80E01H501U",
    },
  ];
  it("offers a row for each person declared and keeps what the form does not show", () => {
    const drafts = memberDrafts(stored, 2);
    expect(drafts).toHaveLength(2);
    expect(membersFrom(drafts, 2027).problem).toEqual({ key: drafts[1]!.key, field: "role" });
    expect(membersFrom(drafts.slice(0, 1), 2027).members).toEqual([
      { ...stored[0], lastName: undefined },
    ]);
  });
  it("drops the date of birth when the year is corrected", () => {
    const [draft] = memberDrafts(stored, 1);
    const [member] = membersFrom([{ ...draft!, yearText: "1981" }], 2027).members!;
    expect(member).toMatchObject({ birthYear: 1981, taxCode: "RSSMRA80E01H501U" });
    expect(member).not.toHaveProperty("birthDate");
  });
  it("refuses a half-typed year and always has the applicant", () => {
    const [applicant] = memberDrafts([], null, { firstName: "Ada", lastName: null });
    expect(applicant).toMatchObject({ role: "richiedente", firstName: "Ada", lastName: "" });
    const half = { ...applicant!, firstName: "Ada", yearText: "19" };
    expect(membersFrom([half], 2027).problem?.field).toBe("yearText");
    expect(membersFrom([{ ...emptyDraft("x"), role: "figlio" }], 2027).problem?.field).toBe(
      "firstName",
    );
  });
});
