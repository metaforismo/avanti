import { describe, expect, it } from "vitest";
import {
  linkedMonths,
  monthOptions,
  monthRange,
  shiftMonth,
  withFirst,
  withLast,
} from "./report-months";

describe("report months", () => {
  it("covers whole months across the year and in a leap February", () => {
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
    expect(monthRange("2027-11", "2028-02")).toEqual({ from: "2027-11-01", to: "2028-02-29" });
  });
  it("opens an old link with free dates on the months it touches", () => {
    expect(linkedMonths("2027-01-07", "2027-03-15")).toEqual({ first: "2027-01", last: "2027-03" });
  });
  it.each([
    [null, "2027-01-31"],
    ["2027-13-01", "2027-12-31"],
    ["2027-02-01", "2027-01-31"],
    ["2027-01-01", "2028-01-31"],
    ["boh", "boh"],
  ])("refuses an impossible period: %s, %s", (from, to) => {
    expect(linkedMonths(from, to)).toBeNull();
  });
  it("keeps the period in order and within a year whichever end moves", () => {
    expect(withFirst("2027-05", "2027-03")).toEqual({ first: "2027-05", last: "2027-05" });
    expect(withFirst("2026-01", "2027-03")).toEqual({ first: "2026-01", last: "2026-12" });
    expect(withLast("2027-05", "2027-03")).toEqual({ first: "2027-03", last: "2027-03" });
    expect(withLast("2026-01", "2027-03")).toEqual({ first: "2026-04", last: "2027-03" });
  });
  it("lists an older month only if a link asks for it", () => {
    expect(monthOptions("2027-03", ["2024-01"]).at(-1)).toBe("2024-01");
    expect(monthOptions("2027-03", ["2027-02"])).toHaveLength(24);
  });
});
