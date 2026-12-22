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
  /** Monday of the week the case was closed. */
  week: string;
}
export type PilotRegister = {
  enabled: boolean;
  /** Every office of the CAF, closed months only: see `release`. */
  rows: PilotTimingRow[];
  months: string[];
  next: { month: string; from: string };
};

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

const addDays = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
export const monthOf = (week: string) => week.slice(0, 7);
export const shiftMonth = (month: string, by: number) => {
  const [year, index] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(year, index - 1 + by, 1)).toISOString().slice(0, 7);
};
/**
 * The day a month's numbers appear, all at once and for good. A week belongs to the month of its
 * Monday; two weeks after the last one nothing can be added to it any more (a case can be
 * recorded for the week before, not earlier).
 */
export function monthClosesOn(month: string): string {
  const lastDay = addDays(`${shiftMonth(month, 1)}-01`, -1);
  return addDays(weekOf(new Date(`${lastDay}T12:00:00Z`)), 14);
}
export const isMonthClosed = (month: string, now: Date) =>
  calendarDate(now) >= monthClosesOn(month);

/** The closed months that fall whole inside the period, and the first one still to come. */
export function closedMonths(from: string, to: string, now: Date) {
  const months: string[] = [];
  for (let month = monthOf(from); `${month}-01` <= to; month = shiftMonth(month, 1))
    if (
      `${month}-01` >= from &&
      addDays(`${shiftMonth(month, 1)}-01`, -1) <= to &&
      isMonthClosed(month, now)
    )
      months.push(month);
  let next = shiftMonth(monthOf(calendarDate(now)), -2);
  while (isMonthClosed(next, now)) next = shiftMonth(next, 1);
  return { months, next: { month: next, from: monthClosesOn(next) } };
}

const small = (n: number) => n > 0 && n < PUBLISHABLE;
function groupBy<T>(items: T[], key: (item: T) => string) {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  return groups;
}

type Released = {
  /** Cases each office may show by itself. */
  offices: Map<string, PilotTimingRow[]>;
  /** Cases of small offices of a month, enough only together: in the total, under no name. */
  pooled: PilotTimingRow[];
  /** Too few even together: in no number at all. By office, for its own summary. */
  withheld: Set<string>;
  dropped: boolean;
};
/**
 * The only cases any published number may rest on. The unit is one closed month of one office,
 * and it is in every number or in none: with 5 cases or more it counts for the office and the
 * total, with fewer it counts for the total together with the other small offices of that month,
 * or not at all. Whatever two reports are compared (adjacent periods, one office against all,
 * yesterday against today) their difference is therefore made of whole units of at least 5
 * cases: never one case, never one day of one person.
 */
export function release(rows: PilotTimingRow[]): Released {
  const result: Released = {
    offices: new Map(),
    pooled: [],
    withheld: new Set(),
    dropped: false,
  };
  const months = groupBy(rows, (row) => monthOf(row.week));
  for (const month of months.values()) {
    const rest: PilotTimingRow[] = [];
    for (const [officeId, own] of groupBy(month, (row) => row.officeId)) {
      if (own.length >= PUBLISHABLE)
        result.offices.set(officeId, [...(result.offices.get(officeId) ?? []), ...own]);
      else {
        rest.push(...own);
        result.withheld.add(officeId);
      }
    }
    if (rest.length >= PUBLISHABLE) result.pooled.push(...rest);
    else if (rest.length) result.dropped = true;
  }
  return result;
}

/** `null` officeId: the whole CAF. A count is null when every case behind it is held back. */
function scoped(released: Released, officeId: string | null) {
  const rows =
    officeId === null
      ? [...[...released.offices.values()].flat(), ...released.pooled]
      : (released.offices.get(officeId) ?? []);
  const hidden = officeId === null ? released.dropped : released.withheld.has(officeId);
  return { rows, hidden, count: (rows.length === 0 && hidden ? null : rows.length) as PilotCount };
}

const cohort = (rows: PilotTimingRow[], path: PilotTimingRow["path"]) =>
  rows.filter(
    (row) => row.practiceId === PILOT_PRACTICE && row.path === path && row.outcome === "worked",
  );
const timed = (row: PilotTimingRow) => row.seconds !== null;
const answered = (row: PilotTimingRow) => row.completeAtFirst !== null;

/** Median, quartiles and mean of released cases: none under 5. */
function minuteStats(rows: PilotTimingRow[]) {
  if (rows.length < PUBLISHABLE) return { median: null, q1: null, q3: null, mean: null };
  const minutes = rows.map((row) => row.seconds! / 60).sort((a, b) => a - b);
  return {
    median: quantile(minutes, 0.5),
    q1: quantile(minutes, 0.25),
    q3: quantile(minutes, 0.75),
    mean: minutes.reduce((a, b) => a + b, 0) / minutes.length,
  };
}
/**
 * From the protocol's sample on, the share is published even with fewer than 5 cases on one
 * side: it says how many of a group had everything, never which, and hiding it would leave the
 * threshold without an outcome exactly when nearly everyone arrives complete.
 */
function completeShare(rows: PilotTimingRow[]) {
  const complete = rows.filter((row) => row.completeAtFirst).length;
  const shown =
    rows.length >= PILOT_MINIMUM_SAMPLE ||
    (rows.length >= PUBLISHABLE && !small(complete) && !small(rows.length - complete));
  return shown ? complete / rows.length : null;
}

export interface TimingScope {
  summary: PilotTimingSummary;
  /** Exact cases with everything, for the threshold on whole numbers. */
  complete: { avanti: number; abituale: number };
  hidden: boolean;
}
export function timingScope(rows: PilotTimingRow[], officeId: string | null): TimingScope {
  let hidden = false;
  const part = (subset: PilotTimingRow[]) => {
    const result = scoped(release(subset), officeId);
    hidden ||= result.hidden;
    return result;
  };
  const path = (name: PilotTimingRow["path"]) => {
    const own = cohort(rows, name);
    const minutes = part(own.filter(timed));
    const manual = part(own.filter((row) => row.source === "manual"));
    const first = part(own.filter(answered));
    return {
      complete: first.rows.filter((row) => row.completeAtFirst).length,
      summary: {
        minutes: { sample: minutes.count, manual: manual.count, ...minuteStats(minutes.rows) },
        firstVisit: { sample: first.count, share: completeShare(first.rows) },
      } satisfies PilotPathSummary,
    };
  };
  const avanti = path("avanti");
  const abituale = path("abituale");
  const untimed = part(cohort(rows, "avanti").filter((row) => !timed(row)));
  const interrupted = part(
    rows.filter((row) => row.practiceId === PILOT_PRACTICE && row.outcome === "interrupted"),
  );
  return {
    summary: {
      avanti: {
        ...avanti.summary,
        untimed: untimed.count,
        interrupted: interrupted.count,
      },
      abituale: abituale.summary,
    },
    complete: { avanti: avanti.complete, abituale: abituale.complete },
    hidden,
  };
}

/** `office`: the report is about one office alone, and shows what that office may show. */
export function reportTimings(
  { rows, enabled, months, next }: PilotRegister,
  officeIds: string[],
  office: string | null,
): PilotReport["timings"] {
  const total = timingScope(rows, office);
  const worked = cohort(rows, "avanti");
  return {
    enabled,
    practiceId: PILOT_PRACTICE,
    months,
    next,
    withheld: total.hidden,
    otherPractices: scoped(release(rows.filter((row) => row.practiceId !== PILOT_PRACTICE)), office)
      .count,
    missing: PILOT_MISSING_GROUPS.map((group) => ({
      group,
      count: scoped(release(worked.filter((row) => row.missing.includes(group))), office).rows
        .length,
    }))
      .filter((cell) => cell.count > 0)
      .sort((a, b) => b.count - a.count),
    total: total.summary,
    offices: officeIds.map((officeId) => ({
      officeId,
      summary: timingScope(rows, officeId).summary,
    })),
  };
}

export type RegisterCell = {
  month: string;
  /** Null: the small offices of that month together. */
  officeId: string | null;
  path: PilotTimingRow["path"];
  timed: number;
  median: number | null;
  q1: number | null;
  q3: number | null;
  answered: number;
  complete: number | null;
};
/** The register as it leaves Avanti: the units above, one per line, never a case. */
export function registerCells(rows: PilotTimingRow[]): RegisterCell[] {
  const cells: RegisterCell[] = [];
  for (const month of [...new Set(rows.map((row) => monthOf(row.week)))].sort())
    for (const path of ["avanti", "abituale"] as const) {
      const own = cohort(rows, path).filter((row) => monthOf(row.week) === month);
      const minutes = release(own.filter(timed));
      const first = release(own.filter(answered));
      const offices = [...new Set([...minutes.offices.keys(), ...first.offices.keys()])].sort();
      for (const officeId of [...offices, null]) {
        const of = ({ offices, pooled }: Released) =>
          officeId === null ? pooled : (offices.get(officeId) ?? []);
        const { median, q1, q3 } = minuteStats(of(minutes));
        if (of(minutes).length + of(first).length === 0) continue;
        cells.push({
          month,
          officeId,
          path,
          timed: of(minutes).length,
          median,
          q1,
          q3,
          answered: of(first).length,
          complete: of(first).length ? completeShare(of(first)) : null,
        });
      }
    }
  return cells;
}

const enough = (sample: PilotCount): sample is number =>
  typeof sample === "number" && sample >= PILOT_MINIMUM_SAMPLE;

/**
 * Thresholds 1 and 2. Only the register's own cases count: the minutes the CAF declared in the
 * settings are never subtracted from anything. No rounding before the decision.
 */
export function timingThresholds(
  { summary, complete }: Pick<TimingScope, "summary" | "complete">,
  enabled: boolean,
): [PilotThreshold, PilotThreshold] {
  const missing = enabled
    ? `Servono almeno ${PILOT_MINIMUM_SAMPLE} casi per percorso nei mesi già chiusi del registro dei tempi.`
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
      "Mediana dei minuti attivi del percorso abituale meno mediana con Avanti, stessa pratica e stessi mesi. Risultato operativo, non prova causale.";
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
    // Whole numbers: 0.75 − 0.6 is not 0.15 in floating point.
    const gain = complete.avanti * first.baselineSample - complete.abituale * first.sample;
    const pairs = first.sample * first.baselineSample;
    first.observed = (gain * 100) / pairs;
    first.outcome = gain * 100 >= 15 * pairs ? "raggiunta" : "non_raggiunta";
    first.reason =
      "Quota di persone che al primo appuntamento avevano tutto, secondo l'operatore: con Avanti meno percorso abituale. Risultato operativo, non prova causale.";
  }
  return [minutes, first];
}
