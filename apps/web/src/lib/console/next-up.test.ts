import { describe, expect, it } from "vitest";
import type { CaseListItem } from "@avanti/contracts";
import { nextUpPath, nextUpReason, pickNextUp, ticketNumber, waitShort } from "./next-up";

function item(id: string, extra: Partial<CaseListItem> = {}): CaseListItem {
  return {
    nearReadyBadge: false,
    hasCitizenQuestion: false,
    id,
    reference: `AV-2026-0000${id.padStart(2, "0")}`,
    citizenName: `Persona ${id}`,
    practice: null,
    status: "submitted",
    language: "it",
    office: { id: "o", name: "Milano Loreto" } as CaseListItem["office"],
    assignee: null,
    progress: { documentsDone: 1, documentsRequired: 3 } as CaseListItem["progress"],
    blockers: 0,
    warnings: 0,
    aiAttention: null,
    aiPriority: null,
    createdAt: "2027-01-10T09:00:00.000Z",
    updatedAt: "2027-01-10T09:00:00.000Z",
    submittedAt: "2027-01-10T09:00:00.000Z",
    erasureRequestedAt: null,
    waiting: { since: "2027-01-10T09:00:00.000Z", days: 1, overdue: false },
    ...extra,
  };
}

describe("pickNextUp", () => {
  it("asks only for unassigned sent cases, oldest first", () => {
    expect(nextUpPath()).toBe("/api/cases?status=submitted&limit=50&assignee=none&sort=waiting");
  });

  it("calls only the chosen office's numbers", () => {
    expect(nextUpPath("loreto")).toBe(
      "/api/cases?status=submitted&limit=50&officeId=loreto&assignee=none&sort=waiting",
    );
  });

  it("calls whoever waited past the threshold before anything Avanti suggests", () => {
    const list = [
      item("1"),
      item("2", { aiPriority: "near_ready" }),
      item("3", { waiting: { since: "x", days: 4, overdue: true } }),
    ];
    const next = pickNextUp(list)!;
    expect(next.item.id).toBe("3");
    expect(next.reason).toBe("overdue");
    expect(nextUpReason(next)).toBe("aspetta da 4 giorni, oltre i 2 lavorativi");
  });

  it("then nearly ready, then quick review, then the oldest", () => {
    const quick = item("2", { aiPriority: "quick_review" });
    const near = item("3", { aiPriority: "near_ready" });
    expect(pickNextUp([item("1"), quick, near])!.item.id).toBe("3");
    expect(pickNextUp([item("1"), quick])).toMatchObject({ reason: "quick_review" });
    expect(pickNextUp([item("1"), item("4")])).toMatchObject({
      item: { id: "1" },
      reason: "oldest",
    });
    expect(pickNextUp([item("4")])).toMatchObject({ reason: "only" });
  });

  it("never offers a case someone took, one already tried or one no longer sent", () => {
    const list = [
      item("1", { assignee: { id: "m", name: "Marta" } }),
      item("2"),
      item("3", { status: "in_review" }),
      item("4"),
    ];
    expect(pickNextUp(list)!.item.id).toBe("2");
    expect(pickNextUp(list, new Set(["2"]))!.item.id).toBe("4");
    expect(pickNextUp(list, new Set(["2", "4"]))).toBeNull();
    expect(pickNextUp([])).toBeNull();
  });
});

describe("ticketNumber", () => {
  it("is the office's telling initial and the last three digits", () => {
    expect(ticketNumber({ reference: "AV-2026-000017", office: item("1").office })).toEqual({
      letter: "M",
      digits: "017",
    });
    expect(
      ticketNumber({
        reference: "AV-7",
        office: { id: "o", name: "CAF Centro Ørsta" } as CaseListItem["office"],
      }),
    ).toEqual({ letter: "Ø", digits: "007" });
    expect(ticketNumber({ reference: "AV-2026-000123", office: null })).toEqual({
      letter: "",
      digits: "123",
    });
  });
});

describe("waitShort", () => {
  it("never says «0 g»", () => {
    expect(waitShort(0)).toBe("oggi");
    expect(waitShort(9)).toBe("9 g");
  });
});
