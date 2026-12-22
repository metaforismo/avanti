import { z } from "zod";
import { LANGUAGES, PILOT_MISSING_GROUPS, PRACTICE_IDS } from "./constants";

const date = z.iso.date();
/**
 * Whole calendar months, at most twelve. With free dates, two reports that differ by one day
 * would give that day's cases by subtraction, and on a rota one day is one person's work.
 */
const wholeMonths = (q: { from: string; to: string }) => {
  if (q.from > q.to || !q.from.endsWith("-01")) return false;
  const after = new Date(`${q.to}T00:00:00Z`);
  after.setUTCDate(after.getUTCDate() + 1);
  const start = new Date(`${q.from}T00:00:00Z`);
  const months =
    (after.getUTCFullYear() - start.getUTCFullYear()) * 12 +
    after.getUTCMonth() -
    start.getUTCMonth();
  return after.getUTCDate() === 1 && months <= 12;
};
const PERIOD_MESSAGE = "Scegli mesi interi, al massimo dodici.";
export const PilotReportQuery = z
  .object({
    from: date,
    to: date,
    office: z.string().min(1).max(64).optional(),
    format: z.enum(["json", "csv", "pdf"]).default("json"),
  })
  .strict()
  .refine(wholeMonths, { message: PERIOD_MESSAGE });
/** The register's aggregates by month: whole CAF only, so `office` is refused. */
export const PilotRegisterQuery = z
  .object({ from: date, to: date })
  .strict()
  .refine(wholeMonths, { message: PERIOD_MESSAGE });
export type PilotReportQuery = z.infer<typeof PilotReportQuery>;

/** null means complementary suppression; zero is public, positive cells below five are masked. */
export const PilotCount = z.union([
  z
    .number()
    .int()
    .nonnegative()
    .refine((n) => n === 0 || n >= 5),
  z.literal("<5"),
  z.null(),
]);
const measurement = z.object({
  label: z.string(),
  value: z.number().nonnegative().nullable(),
  sample: PilotCount,
});
export const PilotThreshold = z.object({
  id: z.enum(["net_minutes_saved", "completeness_gain_pp", "delivery_rate"]),
  target: z.number(),
  unit: z.enum(["minutes", "percentage_points", "ratio"]),
  minimumSample: z.number().int().positive(),
  sample: PilotCount,
  baselineSample: PilotCount,
  observed: z.number().nullable(),
  outcome: z.enum(["raggiunta", "non_raggiunta", "dati_insufficienti"]),
  reason: z.string(),
});
export const PilotReportGroup = z.object({
  office: z.object({ id: z.string(), name: z.string() }).nullable(),
  starts: PilotCount,
  deliveries: PilotCount,
  deliveryRate: measurement,
  completeness: measurement.extend({ complete: PilotCount, missing: PilotCount }),
  integrations: z.object({ requests: PilotCount, cases: PilotCount }),
  byLanguage: z.array(z.object({ language: z.enum(LANGUAGES), count: PilotCount })),
  byPractice: z.array(z.object({ practiceId: z.enum(PRACTICE_IDS).nullable(), count: PilotCount })),
  thresholds: z.array(PilotThreshold),
});
/** Quartiles by linear interpolation; hidden (null) under 5 timed cases. */
const pathMinutes = z.object({
  sample: PilotCount,
  /** Timed cases whose minutes were typed or corrected by hand. */
  manual: PilotCount,
  median: z.number().nonnegative().nullable(),
  q1: z.number().nonnegative().nullable(),
  q3: z.number().nonnegative().nullable(),
  /** For the economic estimate only: the threshold is decided on medians. */
  mean: z.number().nonnegative().nullable(),
});
const pathFirstVisit = z.object({ sample: PilotCount, share: z.number().min(0).max(1).nullable() });
export const PilotPathSummary = z.object({ minutes: pathMinutes, firstVisit: pathFirstVisit });
export const PilotTimingSummary = z.object({
  avanti: PilotPathSummary.extend({
    /** Finished cases nobody timed: they are missing from the median. */
    untimed: PilotCount,
    /** Closed without being finished: their time is not in the median. */
    interrupted: PilotCount,
  }),
  abituale: PilotPathSummary,
});
export type PilotPathSummary = z.infer<typeof PilotPathSummary>;
export type PilotTimingSummary = z.infer<typeof PilotTimingSummary>;

export const PilotReport = z.object({
  version: z.literal(1),
  generatedAt: z.iso.datetime({ offset: true }),
  period: z.object({
    from: date,
    to: date,
    timeZone: z.literal("Europe/Rome"),
    startInclusive: z.iso.datetime(),
    endExclusive: z.iso.datetime(),
    observedUntilExclusive: z.iso.datetime(),
  }),
  baseline: z.object({
    manualMinutesPerCase: z.number().nullable(),
    sample: z.null(),
    completeAtFirstAppointment: z.null(),
    label: z.string(),
  }),
  method: z.array(z.string()),
  /** The pilot's register of work times, by path and office: never by operator. */
  timings: z.object({
    enabled: z.boolean(),
    /** Closed months of the period: the only ones in the figures, and they no longer change. */
    months: z.array(z.string().regex(/^\d{4}-\d{2}$/)),
    /** The first month still to come, and the day its cases enter the report. */
    next: z.object({ month: z.string().regex(/^\d{4}-\d{2}$/), from: date }),
    /** Some cases are in no figure: their month had too few of them, all offices together. */
    withheld: z.boolean(),
    /** Both paths are compared on this practice only: the protocol's main cohort. */
    practiceId: z.enum(PRACTICE_IDS),
    /** Rows of other practices in the period, left out of the comparison. */
    otherPractices: PilotCount,
    /** Kinds of document missing at the first appointment, most frequent first. */
    missing: z.array(z.object({ group: z.enum(PILOT_MISSING_GROUPS), count: PilotCount })),
    total: PilotTimingSummary,
    offices: z.array(z.object({ officeId: z.string(), summary: PilotTimingSummary })),
  }),
  total: PilotReportGroup,
  offices: z.array(PilotReportGroup),
});
export type PilotReport = z.infer<typeof PilotReport>;
export type PilotReportGroup = z.infer<typeof PilotReportGroup>;
export type PilotThreshold = z.infer<typeof PilotThreshold>;
export type PilotCount = z.infer<typeof PilotCount>;
