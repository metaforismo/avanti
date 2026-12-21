import { describe, expect, it } from "vitest";
import { PilotReportQuery } from "@avanti/contracts";
import { calculatePilotReport } from "./pilot-report";
import { pilotRegisterCsv, pilotReportCsv } from "./pilot-report-export";
import { maskAcross, quantile, weekOf, type PilotTimingRow } from "./pilot-timing-stats";

const offices = [
  { id: "a", name: "Centro" },
  { id: "b", name: "Nord" },
];
const q = PilotReportQuery.parse({ from: "2027-01-01", to: "2027-03-31" });
const now = new Date("2027-04-02T10:00:00Z");
const rows = (n: number, minutes: number, extra: Partial<PilotTimingRow> = {}): PilotTimingRow[] =>
  Array.from({ length: n }, () => ({
    officeId: "a",
    path: "avanti",
    practiceId: "isee_ordinario",
    seconds: minutes * 60,
    source: "timer",
    completeAtFirst: true,
    missing: [],
    outcome: "worked",
    ...extra,
  }));
const usual = (n: number, minutes: number, extra: Partial<PilotTimingRow> = {}) =>
  rows(n, minutes, { path: "abituale", source: "manual", ...extra });
const report = (data: PilotTimingRow[], enabled = true, baseline: number | null = 45) =>
  calculatePilotReport(q, [], [], offices, baseline, now, { enabled, rows: data });
const threshold = (data: PilotTimingRow[], id: string, enabled = true) =>
  report(data, enabled).total.thresholds.find((t) => t.id === id)!;

describe("weeks and quantiles", () => {
  it("counts weeks from Monday in the Italian calendar, across midnight and new year", () => {
    expect(weekOf(new Date("2027-01-01T10:00:00Z"))).toBe("2026-12-28");
    // Sunday 23:30 UTC is already Monday in Rome.
    expect(weekOf(new Date("2027-01-10T23:30:00Z"))).toBe("2027-01-11");
    expect(weekOf(new Date("2027-01-11T10:00:00Z"), 1)).toBe("2027-01-04");
  });
  it("interpolates quartiles like a spreadsheet", () => {
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(quantile([1, 2, 3, 4], 0.25)).toBe(1.75);
    expect(quantile([7], 0.75)).toBe(7);
  });
});

describe("threshold 1: net minutes", () => {
  it("needs 50 cases on both sides: 49 stays «dati insufficienti» with no difference shown", () => {
    for (const data of [
      [...rows(49, 20), ...usual(50, 30)],
      [...rows(50, 20), ...usual(49, 30)],
    ])
      expect(threshold(data, "net_minutes_saved")).toMatchObject({
        outcome: "dati_insufficienti",
        observed: null,
      });
    expect(threshold([...rows(50, 20), ...usual(50, 30)], "net_minutes_saved")).toMatchObject({
      outcome: "raggiunta",
      observed: 10,
      sample: 50,
      baselineSample: 50,
    });
  });
  it("decides at exactly 5 minutes without rounding, and shows a loss as such", () => {
    const at = (saved: number) =>
      threshold([...rows(50, 20), ...usual(50, 20 + saved)], "net_minutes_saved");
    expect(at(5).outcome).toBe("raggiunta");
    expect(at(4.9).outcome).toBe("non_raggiunta");
    expect(at(-3)).toMatchObject({ outcome: "non_raggiunta", observed: -3 });
  });
  it("never uses the declared baseline, whatever it says", () => {
    const r = report(rows(60, 10), true, 45);
    expect(r.total.thresholds[0]).toMatchObject({ outcome: "dati_insufficienti", observed: null });
    expect(r.timings.total.abituale.minutes.median).toBeNull();
  });
  it("compares the same practice only and says how many rows were left out", () => {
    const data = [
      ...rows(50, 20),
      ...usual(49, 30),
      ...usual(8, 90, { practiceId: "modello_730" }),
    ];
    expect(threshold(data, "net_minutes_saved").outcome).toBe("dati_insufficienti");
    expect(report(data).timings.otherPractices).toBe(8);
  });
  it("declares untimed and interrupted cases and keeps them out of the median", () => {
    const { avanti } = report([
      ...rows(10, 20),
      ...rows(6, 0, { seconds: null, source: null }),
      ...rows(7, 2, { outcome: "interrupted" }),
    ]).timings.total;
    expect(avanti).toMatchObject({
      untimed: 6,
      interrupted: 7,
      minutes: { sample: 10, median: 20, q1: 20, q3: 20, mean: 20, manual: 0 },
    });
  });
});

describe("threshold 2: complete at the first appointment", () => {
  const answered = (n: number, complete: number, make: typeof rows) => [
    ...make(complete, 20),
    ...make(n - complete, 20, { completeAtFirst: false, missing: ["redditi"] }),
  ];
  it("decides at exactly 15 points, where floating point would miss it", () => {
    // 75% against 60%: 0.75 - 0.6 is 0.15000000000000002, and 0.6 - 0.45 is 0.14999…
    const at = (a: number, b: number) =>
      threshold([...answered(100, a, rows), ...answered(100, b, usual)], "completeness_gain_pp");
    expect(at(75, 60)).toMatchObject({ outcome: "raggiunta", observed: 15 });
    expect(at(60, 45)).toMatchObject({ outcome: "raggiunta", observed: 15 });
    expect(at(74, 60).outcome).toBe("non_raggiunta");
  });
  it("has an outcome also when nearly everyone had everything", () => {
    expect(
      threshold([...answered(50, 48, rows), ...answered(50, 30, usual)], "completeness_gain_pp"),
    ).toMatchObject({ outcome: "raggiunta", observed: 36 });
  });
  it("leaves who did not answer out of the denominator", () => {
    const data = [...answered(50, 40, rows), ...rows(30, 20, { completeAtFirst: null })];
    expect(report(data).timings.total.avanti.firstVisit).toEqual({ sample: 50, share: 0.8 });
  });
});

describe("privacy of the register", () => {
  it("hides minutes under 5 cases and never publishes one person's time", () => {
    const r = report(rows(4, 33));
    expect(r.timings.total.avanti.minutes).toEqual({
      sample: "<5",
      manual: null,
      median: null,
      q1: null,
      q3: null,
      mean: null,
    });
    expect(pilotReportCsv(r)).not.toContain("33");
  });
  it("masks a second office when one small office could be found by subtraction", () => {
    expect(maskAcross([20, 3])).toEqual([null, "<5"]);
    expect(maskAcross([20, 3, 4])).toEqual([20, "<5", "<5"]);
    expect(maskAcross([20, 9, 1, 0])).toEqual([20, null, "<5", 0]);
    expect(maskAcross([3, 0])).toEqual(["<5", 0]);
    for (const values of [
      [6, 1, 1],
      [50, 5, 2],
      [8, 8, 4],
    ]) {
      const shown = maskAcross(values);
      const hidden = values.filter((_, i) => typeof shown[i] !== "number");
      expect(hidden.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(5);
    }
  });
  it("a small register in one office does not hide the counts of the cases", () => {
    const cases = Array.from({ length: 20 }, (_, i) => ({
      id: `c${i}`,
      officeId: i % 2 ? "a" : "b",
      createdAt: "2027-01-05T10:00:00Z",
      submittedAt: "2027-01-05T10:12:00Z",
      firstSubmissionComplete: true,
      reviewStartedAt: null,
      language: "it" as const,
      practiceId: "isee_ordinario" as const,
    }));
    const events = cases.map((row) => ({
      caseId: row.id,
      type: "review.completed",
      at: "2027-01-06T10:00:00Z",
      metadata: { durationMinutes: 20 },
    }));
    const r = calculatePilotReport(q, cases, events, offices, null, now, {
      enabled: true,
      rows: rows(3, 20),
    });
    expect(r.total.starts).toBe(20);
    expect(r.offices[0]!.thresholds[0]!.sample).toBe("<5");
  });
  it("publishes the register row by row only from 5 cases per path, sorted by minutes", () => {
    const csv = pilotRegisterCsv([...rows(2, 30), ...rows(4, 9.5), ...usual(4, 61)]);
    expect(csv.match(/cronometro/g)).toHaveLength(6);
    expect(csv.indexOf('"9,5"')).toBeLessThan(csv.indexOf('"30,0"'));
    expect(csv).toContain("meno di 5 casi");
    expect(csv).not.toContain("61");
  });
  it("says the register is off instead of asking for more cases", () => {
    expect(threshold([], "net_minutes_saved", false).reason).toContain("spento");
  });
});
