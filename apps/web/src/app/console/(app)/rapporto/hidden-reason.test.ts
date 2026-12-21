import { describe, expect, it } from "vitest";
import type { PilotCount, PilotReportGroup } from "@avanti/contracts";
import { hiddenBecause } from "./hidden-reason";

const measurement = { label: "", value: null, sample: null };
function group(
  office: string | null,
  starts: PilotCount,
  extra: Partial<PilotReportGroup> = {},
): PilotReportGroup {
  return {
    office: office ? { id: office.toLowerCase().replace(/ /g, "-"), name: office } : null,
    starts,
    deliveries: starts,
    deliveryRate: measurement,
    completeness: { ...measurement, complete: null, missing: 0 },
    integrations: { requests: 0, cases: 0 },
    times: [],
    byLanguage: [],
    byPractice: [],
    thresholds: [],
    ...extra,
  };
}

describe("hiddenBecause", () => {
  it("names the small office and offers the publishable one alone", () => {
    const centro = group("Milano Centro", 14, { byLanguage: [{ language: "it", count: 14 }] });
    const result = hiddenBecause({
      total: group(null, null),
      offices: [centro, group("Milano Loreto", "<5")],
    });
    expect(result.reasons).toEqual([
      {
        short: "Milano Loreto ha meno di 5 pratiche",
        long: "lo sportello Milano Loreto ha meno di 5 pratiche avviate",
      },
    ]);
    expect(result.alone).toEqual([{ id: "milano-centro", name: "Milano Centro" }]);
  });

  it("pooled languages are no reason: only small offices and counts hide a total", () => {
    const languages = (["ar", "bn", "it"] as const).map((language) => ({
      language,
      count: language === "it" ? 40 : null,
    }));
    const result = hiddenBecause({
      total: group(null, 50, { byLanguage: languages }),
      offices: [group("Milano Centro", 50, { byLanguage: languages })],
    });
    expect(result.reasons).toEqual([]);
  });

  it("a single office report has no office to blame and none to offer", () => {
    const result = hiddenBecause({
      total: group(null, null, { deliveries: "<5" }),
      offices: [group("Milano Centro", null, { deliveries: "<5" })],
    });
    expect(result.reasons.map((r) => r.short)).toEqual(["un conteggio del periodo è sotto 5"]);
    expect(result.alone).toEqual([]);
  });
});
