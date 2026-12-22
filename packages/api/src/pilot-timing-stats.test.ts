import { describe, expect, it } from "vitest";
import { PilotReportQuery } from "@avanti/contracts";
import { calculatePilotReport } from "./pilot-report";
import { pilotRegisterCsv, pilotReportCsv } from "./pilot-report-export";
import {
  closedMonths,
  isMonthClosed,
  monthClosesOn,
  monthOf,
  quantile,
  registerCells,
  weekOf,
  type PilotTimingRow,
} from "./pilot-timing-stats";

const offices = [
  { id: "a", name: "Centro" },
  { id: "b", name: "Nord" },
];
const q = PilotReportQuery.parse({ from: "2027-01-01", to: "2027-03-31" });
const now = new Date("2027-04-12T10:00:00Z");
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
    week: "2027-02-08",
    ...extra,
  }));
const usual = (n: number, minutes: number, extra: Partial<PilotTimingRow> = {}) =>
  rows(n, minutes, { path: "abituale", source: "manual", ...extra });
const report = (data: PilotTimingRow[], enabled = true, baseline: number | null = 45) =>
  calculatePilotReport(q, [], [], offices, baseline, now, {
    enabled,
    rows: data,
    ...closedMonths(q.from, q.to, now),
  });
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
  it("closes a month only when nothing can be added to its last week any more", () => {
    // Sunday 31 January: its week starts on the 25th; cases for it can be typed until 7 February.
    expect(monthClosesOn("2027-01")).toBe("2027-02-08");
    // Wednesday 31 March: the week starts on the 29th and goes on into April.
    expect(monthClosesOn("2027-03")).toBe("2027-04-12");
    expect(isMonthClosed("2027-03", new Date("2027-04-11T21:59:00Z"))).toBe(false);
    expect(isMonthClosed("2027-03", new Date("2027-04-11T22:00:00Z"))).toBe(true);
    expect(closedMonths("2027-01-01", "2027-03-31", new Date("2027-03-20T10:00:00Z"))).toEqual({
      months: ["2027-01", "2027-02"],
      next: { month: "2027-03", from: "2027-04-12" },
    });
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
  it("holds back a month with fewer than 5 cases: no count, no minutes, and it says so", () => {
    const r = report(rows(4, 33));
    expect(r.timings.withheld).toBe(true);
    expect(r.timings.total.avanti.minutes).toEqual({
      sample: null,
      manual: 0,
      median: null,
      q1: null,
      q3: null,
      mean: null,
    });
    expect(pilotReportCsv(r)).not.toContain("33");
  });
  it("a small register in one office does not hide the counts of the cases", () => {
    const cases = Array.from({ length: 20 }, (_, i) => ({
      id: `c${i}`,
      officeId: i % 2 ? "a" : "b",
      createdAt: "2027-01-05T10:00:00Z",
      submittedAt: "2027-01-05T10:12:00Z",
      firstSubmissionComplete: true,
      language: "it" as const,
      practiceId: "isee_ordinario" as const,
    }));
    const r = calculatePilotReport(q, cases, [], offices, null, now, {
      enabled: true,
      rows: rows(3, 20),
      ...closedMonths(q.from, q.to, now),
    });
    expect(r.total.starts).toBe(20);
    expect(r.offices[0]!.thresholds[0]!.sample).toBeNull();
  });
  it("exports months, never cases: small offices together, or not at all", () => {
    const csv = pilotRegisterCsv(
      registerCells([
        ...rows(6, 30),
        ...rows(3, 90, { officeId: "b" }),
        ...rows(4, 61, { week: "2027-01-11" }),
        ...usual(3, 40),
        ...usual(2, 44, { officeId: "b" }),
      ]),
      offices,
    );
    const lines = csv.trim().split("\r\n").slice(1);
    expect(lines).toEqual([
      '"2027-02","Centro","Con Avanti","6","30,0","30,0","30,0","6","100,0"',
      '"2027-02","Sportelli con meno di 5 casi, insieme","Percorso abituale","5","40,0","40,0","44,0","5","100,0"',
    ]);
  });
  it("says the register is off instead of asking for more cases", () => {
    expect(threshold([], "net_minutes_saved", false).reason).toContain("spento");
  });
});

/**
 * The attack: whoever may ask for reports asks for many and subtracts them. Two offices with a
 * rota, five weeks a month, every minute different, so any difference would name its cases.
 */
describe("no case can be singled out by comparing reports", () => {
  const months = ["2027-01", "2027-02", "2027-03"];
  const mondays = ["2027-01-04", "2027-01-11", "2027-02-01", "2027-02-22", "2027-03-29"];
  /** Deterministic: the counts per office and week go from 0 to 7, with many under 5. */
  const register = (seed: number): PilotTimingRow[] =>
    mondays.flatMap((week, w) =>
      offices.flatMap((office, o) =>
        (["avanti", "abituale"] as const).flatMap((path, p) =>
          Array.from({ length: (seed * (w + 2) + o * 3 + p * 5) % 8 }, (_, i) => ({
            ...rows(1, 0)[0]!,
            officeId: office.id,
            path,
            week,
            seconds: 60 * (10 + w * 100 + o * 40 + p * 20 + i * 1.37),
            completeAtFirst: (i + w) % 3 > 0,
          })),
        ),
      ),
    );
  const ask = (data: PilotTimingRow[], from: number, to: number, office?: string) => {
    const last = new Date(Date.UTC(2027, to + 1, 0)).toISOString().slice(0, 10);
    const query = PilotReportQuery.parse({ from: `${months[from]}-01`, to: last, office });
    const closed = closedMonths(query.from, query.to, now);
    return calculatePilotReport(query, [], [], offices, null, now, {
      enabled: true,
      rows: data.filter((row) => closed.months.includes(monthOf(row.week))),
      ...closed,
    }).timings;
  };
  const windows = [
    [0, 0],
    [1, 1],
    [2, 2],
    [0, 1],
    [1, 2],
    [0, 2],
  ] as const;

  it("every difference between two published counts is 0 or at least 5 cases", () => {
    let compared = 0;
    for (let seed = 0; seed < 40; seed++) {
      const data = register(seed);
      for (const path of ["avanti", "abituale"] as const) {
        // Everything one can ask: every window, the whole CAF and each office, alone or listed.
        const published = windows.flatMap(([from, to]) => {
          const all = ask(data, from, to);
          return [
            { from, to, office: null, minutes: all.total[path].minutes },
            ...all.offices.map((o) => ({
              from,
              to,
              office: o.officeId as string | null,
              minutes: o.summary[path].minutes,
            })),
            ...offices.map((o) => ({
              from,
              to,
              office: o.id as string | null,
              minutes: ask(data, from, to, o.id).total[path].minutes,
            })),
          ];
        });
        for (const wide of published)
          for (const narrow of published) {
            const nested =
              wide.from <= narrow.from &&
              wide.to >= narrow.to &&
              (wide.office === null || wide.office === narrow.office);
            const [a, b] = [wide.minutes, narrow.minutes];
            if (!nested || typeof a.sample !== "number" || typeof b.sample !== "number") continue;
            const cases = a.sample - b.sample;
            expect(cases === 0 || cases >= 5, `${seed} ${path}`).toBe(true);
            // Weighted means subtract too: the rest is the mean of those 5 or more, or nothing.
            if (cases === 0 && a.mean !== null) expect(a.mean).toBeCloseTo(b.mean!, 9);
            compared++;
          }
        // All the offices together, taken from the total.
        for (const [from, to] of windows) {
          const all = ask(data, from, to);
          const total = all.total[path].minutes.sample;
          const own = all.offices.map((o) => o.summary[path].minutes.sample);
          if (typeof total !== "number") continue;
          const rest = own.reduce<number>((sum, n) => sum - (typeof n === "number" ? n : 0), total);
          expect(rest === 0 || rest >= 5).toBe(true);
        }
      }
    }
    expect(compared).toBeGreaterThan(5000);
  });
  it("one more case in an office is invisible until its month has five", () => {
    const base = [...rows(8, 30, { officeId: "b" }), ...rows(3, 20)];
    const strip = (data: PilotTimingRow[]) => JSON.stringify(ask(data, 0, 2));
    expect(strip([...base, ...rows(1, 500)])).toBe(strip(base));
    expect(strip([...base, ...rows(2, 500)])).not.toBe(strip(base));
  });
});
