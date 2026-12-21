import { describe, expect, it } from "vitest";
import type { ChecklistItem, DocumentAnalysis, Member } from "@avanti/contracts";
import { paperGroup, paperPlan, placeDocument } from "./papers";
import { requirements } from "./requirements";

const household: Member[] = [
  { id: "m1", role: "richiedente", firstName: "Maria", lastName: "Rossi" },
  { id: "m2", role: "coniuge", firstName: "Luca", lastName: "Bianchi" },
];
const item = (
  requirementId: string,
  key = "case",
  memberId: string | null = null,
  extra: Partial<ChecklistItem> = {},
): ChecklistItem => ({
  id: `${requirementId}:${key}`,
  requirementId,
  group: "identita",
  title: requirementId,
  description: "",
  howToGet: null,
  required: true,
  memberId,
  memberName: household.find((member) => member.id === memberId)?.firstName ?? null,
  status: "missing",
  documentIds: [],
  note: null,
  ...extra,
});
const analysis = (extra: Partial<DocumentAnalysis> = {}): DocumentAnalysis => ({
  engine: "ai",
  detectedRequirementId: null,
  detectedLabel: null,
  confidence: 0.9,
  ownerName: null,
  referenceYear: null,
  expiresOn: null,
  legible: true,
  pagesComplete: true,
  findings: [],
  ...extra,
});
const file = (
  read: DocumentAnalysis | null,
  checklistItemId: string | null = null,
  id = "d1",
  status: "analyzed" | "processing" = "analyzed",
) => ({ id, status, analysis: read, checklistItemId, memberId: null });

const list = [
  item("identity", "m1", "m1"),
  item("identity", "m2", "m2", { required: false }),
  item("tax_code", "m1", "m1"),
  item("tax_code", "m2", "m2"),
  item("rent"),
  item("account_certificate", "account_0_m1", "m1"),
];
const place = (
  read: DocumentAnalysis | null,
  checklist: ChecklistItem[] = list,
  others: ReturnType<typeof file>[] = [],
) => {
  const document = file(read);
  return placeDocument(document, checklist, [document, ...others], household);
};

describe("where an uploaded file goes", () => {
  it("proposes the person whose name is on the paper", () => {
    expect(
      place(analysis({ detectedRequirementId: "tax_code", ownerName: "BIANCHI LUCA" })),
    ).toMatchObject({ itemId: "tax_code:m2", reason: "read" });
  });

  it("asks whose it is when nobody's name was read, that paper first", () => {
    const result = place(analysis({ detectedRequirementId: "tax_code" }));
    expect(result.itemId).toBeNull();
    expect(result.likely).toEqual(["tax_code:m1", "tax_code:m2"]);
  });

  it("does not guess the only person still missing", () => {
    const done = list.map((entry) =>
      entry.id === "tax_code:m1" ? { ...entry, status: "uploaded" as const } : entry,
    );
    const result = place(analysis({ detectedRequirementId: "tax_code" }), done, [
      file(analysis(), "tax_code:m1", "d0"),
    ]);
    expect(result).toMatchObject({ itemId: null, likely: ["tax_code:m2"] });
  });

  it("proposes nothing for a name that belongs to nobody in the family", () => {
    expect(
      place(analysis({ detectedRequirementId: "tax_code", ownerName: "Anna Verdi" })).itemId,
    ).toBeNull();
  });

  it("proposes nothing on a shaky reading, but keeps the hint", () => {
    expect(place(analysis({ detectedRequirementId: "rent", confidence: 0.4 }))).toMatchObject({
      itemId: null,
      likely: ["rent:case"],
    });
  });

  it("says when only the file name speaks, whatever its low confidence", () => {
    expect(
      place(analysis({ engine: "heuristic", detectedRequirementId: "rent", confidence: 0.45 })),
    ).toMatchObject({ itemId: "rent:case", reason: "name" });
  });

  it.each(["account_balance", "account_average", "account_certificate"])(
    "sends a bank paper read as %s to the single certificate",
    (detectedRequirementId) => {
      expect(place(analysis({ detectedRequirementId })).itemId).toBe(
        "account_certificate:account_0_m1",
      );
    },
  );

  it("asks which account when the same person has two", () => {
    const two = [...list, item("account_certificate", "account_1_m1", "m1")];
    const result = place(
      analysis({ detectedRequirementId: "account_certificate", ownerName: "Maria Rossi" }),
      two,
    );
    expect(result.itemId).toBeNull();
    expect(result.likely).toHaveLength(2);
  });

  it("adds a second page to the paper that already has one", () => {
    const done = list.map((entry) =>
      entry.id === "rent:case" ? { ...entry, status: "uploaded" as const } : entry,
    );
    expect(
      place(analysis({ detectedRequirementId: "rent" }), done, [
        file(analysis(), "rent:case", "d0"),
      ]).itemId,
    ).toBe("rent:case");
  });

  it("asks about the last missing paper only for a single unknown file", () => {
    const last = [item("rent"), item("identity", "m1", "m1", { status: "verified" })];
    expect(place(analysis(), last)).toMatchObject({ itemId: "rent:case", reason: "last" });
    expect(place(analysis(), last, [file(analysis(), null, "d2")]).itemId).toBeNull();
  });

  it("offers missing papers first and never one the desk already decided", () => {
    const decided = [item("rent", "case", null, { status: "verified" }), ...list.slice(0, 3)];
    const result = place(analysis(), decided);
    expect(result.others).toEqual(["identity:m1", "identity:m2", "tax_code:m1"]);
  });
});

describe("the order of the papers", () => {
  it("groups one paper for several people and leaves optional ones for last", () => {
    const plan = paperPlan([item("income", "m1", "m1"), ...list]);
    expect(
      plan.map(({ group, kinds }) => [group, kinds.map((kind) => kind.requirementId)]),
    ).toEqual([
      ["home", ["identity", "tax_code", "rent"]],
      ["request", ["income", "account_certificate"]],
      ["later", ["identity"]],
    ]);
    expect(plan[0]!.kinds[1]!.items).toHaveLength(2);
  });

  it("knows where every paper of the catalog comes from", () => {
    for (const requirementId of Object.keys(requirements))
      expect(["home", "request"]).toContain(paperGroup({ requirementId, required: true }));
  });
});
