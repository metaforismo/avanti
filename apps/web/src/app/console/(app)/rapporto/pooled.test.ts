import { describe, expect, it } from "vitest";
import { pooled } from "./pooled";

describe("pooled", () => {
  const cells = [
    { language: "ar", count: 25 },
    { language: "bn", count: null },
    { language: "it", count: 30 },
    { language: "uk", count: null },
  ] as const;

  it("sums the null rows as starts minus the visible ones", () => {
    const { shown, rest } = pooled(60, [...cells]);
    expect(shown.map((c) => c.language)).toEqual(["ar", "it"]);
    expect(rest).toEqual({ cells: [cells[1], cells[3]], count: 5 });
  });
  it("pools nothing when the starts are hidden: each row keeps its dash", () => {
    expect(pooled(null, [...cells])).toEqual({ shown: cells, rest: null });
    expect(pooled("<5", [...cells]).rest).toBeNull();
  });
  it("pools nothing when every row is visible", () => {
    expect(pooled(55, [cells[0], cells[2]]).rest).toBeNull();
  });
  it("can pool the whole distribution", () => {
    expect(pooled(10, [cells[1], cells[3]]).rest?.count).toBe(10);
  });
});
