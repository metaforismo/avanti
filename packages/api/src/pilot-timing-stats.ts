import { calendarDate } from "@avanti/core";
import {
  PILOT_MISSING_GROUPS,
  type PilotCount,
  type PilotPathSummary,
  type PilotReport,
  type PilotThreshold,
  type PilotTimingSummary,
  type PracticeId,
  type UsualCase,
} from "@avanti/contracts";

/** The protocol's main cohort: other practices take other times and would skew both medians. */
export const PILOT_PRACTICE: PracticeId = "isee_ordinario";
export const PILOT_MINIMUM_SAMPLE = 50;
/** Below this a statistic could be one person's time, or one case. */
const PUBLISHABLE = 5;

export interface PilotTimingRow {
  officeId: string;
  path: "avanti" | "abituale";
  practiceId: PracticeId | null;
  seconds: number | null;
  source: "timer" | "manual" | null;
  completeAtFirst: boolean | null;
  missing: UsualCase["missing"];
  outcome: "worked" | "interrupted";
}
export type PilotRegister = { enabled: boolean; rows: PilotTimingRow[] };

/** Monday of the Italian calendar week that holds `now`, as YYYY-MM-DD. */
export function weekOf(now: Date, weeksAgo = 0): string {
  const day = new Date(`${calendarDate(now)}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7) - weeksAgo * 7);
  return day.toISOString().slice(0, 10);
}

/** Linear interpolation between the two closest values (the usual definition in spreadsheets). */
export function quantile(sorted: number[], p: number): number {
  const position = (sorted.length - 1) * p;
  const low = Math.floor(position);
  const high = Math.min(low + 1, sorted.length - 1);
  return sorted[low]! + (sorted[high]! - sorted[low]!) * (position - low);
}

const small = (n: number) => n > 0 && n < PUBLISHABLE;
const count = (n: number): PilotCount => (small(n) ? "<5" : n);

/**
 * One count per office beside a visible total. A single small office would be found by
 * subtraction, so the smallest of the others is hidden too until the hidden ones sum to 5.
 */
export function maskAcross(values: number[]): PilotCount[] {
  const hidden = new Set(values.flatMap((n, i) => (small(n) ? [i] : [])));
  const sum = () => [...hidden].reduce((total, i) => total + values[i]!, 0);
  while (small(sum())) {
    const [next] = values
      .map((n, i) => ({ n, i }))
      .filter(({ n, i }) => n > 0 && !hidden.has(i))
      .sort((a, b) => a.n - b.n || a.i - b.i);
    if (!next) break;
    hidden.add(next.i);
  }
  return values.map((n, i) => (small(n) ? "<5" : hidden.has(i) ? null : n));
}

interface PathFacts {
  minutes: number[];
  manual: number;
  answered: number;
  complete: number;
}
interface Facts {
  avanti: PathFacts & { untimed: number; interrupted: number };
  abituale: PathFacts;
}

function pathFacts(rows: PilotTimingRow[]): PathFacts {
  const timed = rows.filter((row) => row.seconds !== null);
  const answered = rows.filter((row) => row.completeAtFirst !== null);
  return {
    minutes: timed.map((row) => row.seconds! / 60).sort((a, b) => a - b),
    manual: timed.filter((row) => row.source === "manual").length,
    answered: answered.length,
    complete: answered.filter((row) => row.completeAtFirst).length,
  };
}
export function timingFacts(rows: PilotTimingRow[]): Facts {
  const cohort = rows.filter((row) => row.practiceId === PILOT_PRACTICE);
  const avanti = cohort.filter((row) => row.path === "avanti");
  const worked = avanti.filter((row) => row.outcome === "worked");
  return {
    avanti: {
      ...pathFacts(worked),
      untimed: worked.filter((row) => row.seconds === null).length,
      interrupted: avanti.length - worked.length,
    },
    abituale: pathFacts(cohort.filter((row) => row.path === "abituale")),
  };
}

function publishPath(facts: PathFacts, timed: PilotCount, answered: PilotCount): PilotPathSummary {
  const { minutes, complete } = facts;
  const shown = typeof timed === "number" && timed >= PUBLISHABLE;
  const incomplete = facts.answered - complete;
  // From the protocol's sample on, the share is published even with fewer than 5 cases on one
  // side: the register's rows are tied to no case and no person, and hiding it would leave the
  // threshold without an outcome exactly when nearly everyone arrives complete.
  const share =
    typeof answered === "number" &&
    (answered >= PILOT_MINIMUM_SAMPLE ||
      (answered >= PUBLISHABLE && !small(complete) && !small(incomplete)))
      ? complete / facts.answered
      : null;
  return {
    minutes: {
      sample: timed,
      manual: shown ? count(facts.manual) : null,
      median: shown ? quantile(minutes, 0.5) : null,
      q1: shown ? quantile(minutes, 0.25) : null,
      q3: shown ? quantile(minutes, 0.75) : null,
      mean: shown ? minutes.reduce((a, b) => a + b, 0) / minutes.length : null,
    },
    firstVisit: { sample: answered, share },
  };
}

const COUNTS = [
  (f: Facts) => f.avanti.minutes.length,
  (f: Facts) => f.avanti.answered,
  (f: Facts) => f.avanti.untimed,
  (f: Facts) => f.avanti.interrupted,
  (f: Facts) => f.abituale.minutes.length,
  (f: Facts) => f.abituale.answered,
] as const;
/** Every count of every office, masked so that none can be recovered from the total. */
function publish(groups: Facts[], mask: (values: number[]) => PilotCount[]): PilotTimingSummary[] {
  const masked = COUNTS.map((read) => mask(groups.map(read)));
  return groups.map((facts, i) => {
    const [timed, answered, untimed, interrupted, usualTimed, usualAnswered] = masked.map(
      (column) => column[i]!,
    ) as [PilotCount, PilotCount, PilotCount, PilotCount, PilotCount, PilotCount];
    return {
      avanti: { ...publishPath(facts.avanti, timed, answered), untimed, interrupted },
      abituale: publishPath(facts.abituale, usualTimed, usualAnswered),
    };
  });
}

export function reportTimings(
  register: PilotRegister,
  officeIds: string[],
): PilotReport["timings"] {
  const rows = register.rows.filter((row) => officeIds.includes(row.officeId));
  const perOffice = officeIds.map((id) => timingFacts(rows.filter((row) => row.officeId === id)));
  const offices = publish(perOffice, maskAcross);
  const missing = new Map<UsualCase["missing"][number], number>();
  for (const row of rows)
    if (row.practiceId === PILOT_PRACTICE && row.path === "avanti" && row.outcome === "worked")
      for (const group of row.missing) missing.set(group, (missing.get(group) ?? 0) + 1);
  return {
    enabled: register.enabled,
    practiceId: PILOT_PRACTICE,
    otherPractices: count(rows.filter((row) => row.practiceId !== PILOT_PRACTICE).length),
    missing: PILOT_MISSING_GROUPS.filter((group) => missing.has(group))
      .sort((a, b) => missing.get(b)! - missing.get(a)!)
      .map((group) => ({ group, count: count(missing.get(group)!) })),
    total: publish([timingFacts(rows)], (values) => values.map(count))[0]!,
    offices: officeIds.map((officeId, i) => ({ officeId, summary: offices[i]! })),
  };
}

const enough = (sample: PilotCount): sample is number =>
  typeof sample === "number" && sample >= PILOT_MINIMUM_SAMPLE;

/**
 * Thresholds 1 and 2. Only the register's own cases count: the minutes the CAF declared in the
 * settings are never subtracted from anything. No rounding before the decision.
 */
export function timingThresholds(
  summary: PilotTimingSummary,
  facts: Facts,
  enabled: boolean,
): [PilotThreshold, PilotThreshold] {
  const missing = enabled
    ? `Servono almeno ${PILOT_MINIMUM_SAMPLE} casi per percorso nel registro dei tempi.`
    : "Il registro dei tempi è spento: senza casi misurati nei due percorsi non c'è confronto.";
  const minutes: PilotThreshold = {
    id: "net_minutes_saved",
    target: 5,
    unit: "minutes",
    minimumSample: PILOT_MINIMUM_SAMPLE,
    sample: summary.avanti.minutes.sample,
    baselineSample: summary.abituale.minutes.sample,
    observed: null,
    outcome: "dati_insufficienti",
    reason: missing,
  };
  if (enough(minutes.sample) && enough(minutes.baselineSample)) {
    const saved = summary.abituale.minutes.median! - summary.avanti.minutes.median!;
    minutes.observed = saved;
    minutes.outcome = saved >= 5 ? "raggiunta" : "non_raggiunta";
    minutes.reason =
      "Mediana dei minuti attivi del percorso abituale meno mediana con Avanti, stessa pratica e stesse settimane. Risultato operativo, non prova causale.";
  }
  const first: PilotThreshold = {
    id: "completeness_gain_pp",
    target: 15,
    unit: "percentage_points",
    minimumSample: PILOT_MINIMUM_SAMPLE,
    sample: summary.avanti.firstVisit.sample,
    baselineSample: summary.abituale.firstVisit.sample,
    observed: null,
    outcome: "dati_insufficienti",
    reason: missing,
  };
  if (enough(first.sample) && enough(first.baselineSample)) {
    const { avanti, abituale } = facts;
    // Whole numbers: 0.75 − 0.6 is not 0.15 in floating point.
    const gain = avanti.complete * abituale.answered - abituale.complete * avanti.answered;
    const pairs = avanti.answered * abituale.answered;
    first.observed = (gain * 100) / pairs;
    first.outcome = gain * 100 >= 15 * pairs ? "raggiunta" : "non_raggiunta";
    first.reason =
      "Quota di persone che al primo appuntamento avevano tutto, secondo l'operatore: con Avanti meno percorso abituale. Risultato operativo, non prova causale.";
  }
  return [minutes, first];
}
