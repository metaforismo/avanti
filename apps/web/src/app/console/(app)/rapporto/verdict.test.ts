import { describe, expect, it } from "vitest";
import type { PilotCount, PilotReport, PilotThreshold } from "@avanti/contracts";
import { stillMissing, verdict } from "./verdict";

type Outcome = PilotThreshold["outcome"];
const threshold = (id: PilotThreshold["id"], outcome: Outcome, sample: PilotCount = 0) =>
  ({ id, outcome, sample, minimumSample: 50 }) as PilotThreshold;
const three = (a: Outcome, b: Outcome, c: Outcome, sample: PilotCount = 0) => [
  threshold("net_minutes_saved", a),
  threshold("completeness_gain_pp", b),
  threshold("delivery_rate", c, sample),
];
const NONE = "dati_insufficienti";

describe("verdict", () => {
  it("says nothing before the data, and yes only for all three", () => {
    expect(verdict(three(NONE, NONE, NONE))).toMatch(/^Non si può ancora dire/);
    expect(verdict(three("raggiunta", "raggiunta", "raggiunta"))).toMatch(/^Sì/);
  });
  it("names what was missed and what has no data beside what was reached", () => {
    expect(verdict(three("raggiunta", "non_raggiunta", NONE))).toBe(
      "Soglia raggiunta per il tempo risparmiato; non raggiunta per le pratiche complete; ancora senza dati per le pratiche che arrivano.",
    );
  });
});

const path = (timed: PilotCount, answered: PilotCount) => ({
  minutes: { sample: timed },
  firstVisit: { sample: answered },
});
const report = (
  enabled: boolean,
  avanti: ReturnType<typeof path>,
  abituale: ReturnType<typeof path>,
  thresholds: PilotThreshold[],
  running = false,
) =>
  ({
    timings: {
      enabled,
      total: { avanti, abituale },
      next: { month: running ? "2027-01" : "2027-04", from: "2027-02-08" },
    },
    total: { thresholds },
    period: {
      to: "2027-03-31",
      observedUntilExclusive: running ? "2027-02-01" : "2027-04-01",
      endExclusive: "2027-04-01",
    },
  }) as unknown as PilotReport;

describe("stillMissing", () => {
  it("asks to turn the register on before asking for cases", () => {
    const items = stillMissing(report(false, path(0, 0), path(0, 0), three(NONE, NONE, NONE, 80)));
    expect(items.map((item) => item.key)).toEqual(["off"]);
  });
  it("counts what each path still needs, without revealing a masked sample", () => {
    const items = stillMissing(
      report(true, path(50, 41), path("<5", 0), three(NONE, NONE, NONE, 12), true),
    );
    expect(items.map((item) => item.text)).toEqual([
      "Con Avanti: mancano 9 casi su 50 con la risposta sul primo appuntamento.",
      "Percorso abituale: mancano quasi tutti i 50 casi con il tempo e quasi tutti i 50 casi con la risposta sul primo appuntamento.",
      "I casi di gennaio entrano tutti insieme l’8 febbraio.",
      "Pratiche avviate: mancano 38 casi su 50.",
    ]);
  });
  it("does not guess how many are missing when the total is hidden", () => {
    const thresholds = three("raggiunta", "raggiunta", NONE, null);
    const [item] = stillMissing(report(true, path(60, 60), path(60, 60), thresholds));
    expect(item!.text).toMatch(/ne servono 50/);
    expect(item!.text).not.toMatch(/mancano/);
  });
  it("an open period is the only thing missing when the cases are there", () => {
    const thresholds = three("raggiunta", "raggiunta", NONE, 80);
    const items = stillMissing(report(true, path(60, 60), path(60, 60), thresholds, true));
    expect(items.map((item) => item.key)).toEqual(["period"]);
    expect(
      stillMissing(
        report(true, path(60, 60), path(60, 60), three("raggiunta", "raggiunta", "raggiunta")),
      ),
    ).toEqual([]);
  });
});
