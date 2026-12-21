import type { PilotCount, PilotReport, PilotThreshold } from "@avanti/contracts";

const SHORT: Record<PilotThreshold["id"], string> = {
  net_minutes_saved: "il tempo risparmiato",
  completeness_gain_pp: "le pratiche complete",
  delivery_rate: "le pratiche che arrivano",
};
const list = (names: string[]) =>
  names.length > 1 ? `${names.slice(0, -1).join(", ")} e ${names.at(-1)}` : names[0]!;

/**
 * «Sta funzionando?» in one sentence, true to the thresholds: a pilot is not a success because
 * two of three went well, and says nothing at all while they have no outcome.
 */
export function verdict(thresholds: PilotThreshold[]): string {
  const by = (outcome: PilotThreshold["outcome"]) =>
    thresholds.filter((t) => t.outcome === outcome).map((t) => SHORT[t.id]);
  const reached = by("raggiunta");
  const missed = by("non_raggiunta");
  const open = by("dati_insufficienti");
  if (open.length === thresholds.length) return "Non si può ancora dire: nessuna soglia ha i dati.";
  if (reached.length === thresholds.length) return "Sì: le tre soglie sono raggiunte.";
  const parts = [
    reached.length && `raggiunta per ${list(reached)}`,
    missed.length && `non raggiunta per ${list(missed)}`,
    open.length && `ancora senza dati per ${list(open)}`,
  ].filter(Boolean);
  return `Soglia ${parts.join("; ")}.`;
}

export type StillMissing = { key: string; text: string; href: string | null };

const left = (sample: PilotCount, minimum: number) =>
  typeof sample === "number" ? Math.max(0, minimum - sample) : minimum;
const amount = (sample: PilotCount, minimum: number) =>
  typeof sample === "number" && sample > 0
    ? `${left(sample, minimum)} casi su ${minimum}`
    : `quasi tutti i ${minimum} casi`;

/** What stands between the report and an outcome, as things to go and do. */
export function stillMissing(report: Pick<PilotReport, "timings" | "total" | "period">) {
  const { timings, total, period } = report;
  const items: StillMissing[] = [];
  const threshold = (id: PilotThreshold["id"]) => total.thresholds.find((t) => t.id === id);
  const minutes = threshold("net_minutes_saved");
  const first = threshold("completeness_gain_pp");
  const open = [minutes, first].some((t) => t?.outcome === "dati_insufficienti");
  const { avanti, abituale } = timings.total;
  if (open && !timings.enabled && avanti.minutes.sample === 0 && abituale.minutes.sample === 0) {
    items.push({
      key: "off",
      text: "Il registro dei tempi è spento: senza, tempo risparmiato e pratiche complete non hanno dati.",
      href: "/console/tempi",
    });
  } else if (open) {
    const paths = [
      ["Con Avanti", avanti, null],
      ["Percorso abituale", abituale, "/console/tempi"],
    ] as const;
    for (const [name, path, href] of paths) {
      const need = [
        minutes && left(path.minutes.sample, minutes.minimumSample) > 0
          ? `${amount(path.minutes.sample, minutes.minimumSample)} con il tempo`
          : null,
        first && left(path.firstVisit.sample, first.minimumSample) > 0
          ? `${amount(path.firstVisit.sample, first.minimumSample)} con la risposta sul primo appuntamento`
          : null,
      ].filter((part) => part !== null);
      if (need.length) items.push({ key: name, text: `${name}: mancano ${list(need)}.`, href });
    }
  }
  const delivery = threshold("delivery_rate");
  if (delivery?.outcome === "dati_insufficienti") {
    const missing = left(delivery.sample, delivery.minimumSample);
    const running = period.observedUntilExclusive < period.endExclusive;
    if (missing > 0)
      items.push({
        key: "starts",
        text: `Pratiche avviate: mancano ${amount(delivery.sample, delivery.minimumSample)}.`,
        href: null,
      });
    else if (running)
      items.push({
        key: "period",
        text: "Pratiche che arrivano: il periodo non è ancora concluso.",
        href: null,
      });
  }
  return items;
}
