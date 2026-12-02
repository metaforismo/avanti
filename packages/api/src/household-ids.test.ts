import { describe, expect, it } from "vitest";
import { storeMemberIds } from "./household-ids";

describe("storeMemberIds", () => {
  const previous = {
    members: [
      { id: "m1", role: "richiedente" as const, firstName: "Ada", taxCode: "SMPDAA80A41H501P" },
    ],
  };

  it("keeps the fiscal code the CAF typed when the citizen's form resends the member without it", () => {
    const stored = storeMemberIds(
      { members: [{ id: "m1", role: "richiedente", firstName: "Ada", birthYear: 1980 }] },
      previous,
    );
    expect(stored.members).toEqual([
      {
        id: "m1",
        role: "richiedente",
        firstName: "Ada",
        birthYear: 1980,
        taxCode: "SMPDAA80A41H501P",
      },
    ]);
  });

  it("does not give the code to a new person", () => {
    const stored = storeMemberIds(
      { members: [{ role: "richiedente", firstName: "Bruno" }] },
      previous,
      false,
    );
    expect(stored.members).toEqual([expect.not.objectContaining({ taxCode: expect.anything() })]);
  });
});
