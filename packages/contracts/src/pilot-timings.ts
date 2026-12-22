import { z } from "zod";
import {
  PILOT_CODE_PATTERN,
  PILOT_MAX_MINUTES,
  PILOT_MISSING_GROUPS,
  PRACTICE_IDS,
} from "./constants";

/**
 * The pilot's own register: minutes of work and «did they have everything at the first
 * appointment?» for cases done with Avanti and for cases done the usual way. Off until the CAF
 * turns it on. No row says who worked: see docs/research/tempi-lavoro.md.
 */
export const PILOT_TIMING_PATHS = ["avanti", "abituale"] as const;
export const PilotTimingPath = z.enum(PILOT_TIMING_PATHS);
export type PilotTimingPath = z.infer<typeof PilotTimingPath>;

/** `timer`: counted by the stopwatch. `manual`: typed, or corrected, by hand. */
export const PilotTimingSource = z.enum(["timer", "manual"]);
export type PilotTimingSource = z.infer<typeof PilotTimingSource>;

export const PilotMissingGroups = z
  .array(z.enum(PILOT_MISSING_GROUPS))
  .max(PILOT_MISSING_GROUPS.length)
  .transform((groups) => PILOT_MISSING_GROUPS.filter((group) => groups.includes(group)));

/** What the dossier may show while the case is open. Once closed the minutes are not returned. */
export const CaseTiming = z.object({
  seconds: z.number().int().nonnegative().nullable(),
  /** False when a colleague has the case: how long they took on it is not shown to others. */
  visible: z.boolean(),
  /** Its month is in the report: nothing about the case can be added or changed any more. */
  final: z.boolean(),
  completeAtFirst: z.boolean().nullable(),
});
export type CaseTiming = z.infer<typeof CaseTiming>;

/** Seconds of work since the last save. Added, not replaced: two people can work on a case. */
export const AddCaseTimeRequest = z.object({ seconds: z.number().int().min(1).max(7200) }).strict();
export type AddCaseTimeRequest = z.infer<typeof AddCaseTimeRequest>;

/** The whole time of the case, corrected by hand. null: this case has no time worth counting. */
export const SetCaseTimeRequest = z
  .object({ minutes: z.number().int().min(1).max(PILOT_MAX_MINUTES).nullable() })
  .strict();
export type SetCaseTimeRequest = z.infer<typeof SetCaseTimeRequest>;

const firstVisit = {
  completeAtFirst: z.boolean(),
  missing: PilotMissingGroups.default([]),
};
const missingOnlyWhenIncomplete = (value: {
  completeAtFirst: boolean | null;
  missing: readonly string[];
}) => value.completeAtFirst === false || value.missing.length === 0;

export const CaseFirstVisitRequest = z
  .object(firstVisit)
  .strict()
  .refine(missingOnlyWhenIncomplete, { path: ["missing"] });
export type CaseFirstVisitRequest = z.infer<typeof CaseFirstVisitRequest>;

/** A case done the usual way, without Avanti. `.strict()`: any other field is refused. */
export const CreateUsualCaseRequest = z
  .object({
    officeId: z.string().min(1).max(64),
    practiceId: z.enum(PRACTICE_IDS),
    minutes: z.number().int().min(1).max(PILOT_MAX_MINUTES),
    source: PilotTimingSource.default("manual"),
    completeAtFirst: z.boolean().nullable(),
    missing: PilotMissingGroups.default([]),
    /** 0: this week, 1: last week. Never the day. */
    weeksAgo: z.union([z.literal(0), z.literal(1)]).default(0),
    code: z.string().trim().toUpperCase().regex(PILOT_CODE_PATTERN).nullable().default(null),
  })
  .strict()
  .refine(missingOnlyWhenIncomplete, { path: ["missing"] });
export type CreateUsualCaseRequest = z.input<typeof CreateUsualCaseRequest>;

/** Never its minutes: a list of cases with their time, read as it grows, is a time sheet. */
export const UsualCase = z.object({
  id: z.string(),
  officeId: z.string(),
  practiceId: z.enum(PRACTICE_IDS),
  completeAtFirst: z.boolean().nullable(),
  missing: z.array(z.enum(PILOT_MISSING_GROUPS)),
  /** Monday of the week, as a calendar day. */
  week: z.iso.date(),
  code: z.string().nullable(),
  /** Its month is in the report already: the row can no longer be removed. */
  published: z.boolean(),
});
export type UsualCase = z.infer<typeof UsualCase>;

/**
 * The register as the desk sees it: exact counts for internal use (how many are still missing),
 * no minutes of any case, no author. The report publishes medians and holds back small groups.
 */
export const PilotTimingsOverview = z.object({
  practiceId: z.enum(PRACTICE_IDS),
  minimumSample: z.number().int().positive(),
  since: z.iso.date(),
  avanti: z.object({
    timed: z.number().int(),
    untimed: z.number().int(),
    answered: z.number().int(),
  }),
  abituale: z.object({ timed: z.number().int(), answered: z.number().int() }),
  /** The latest cases recorded by hand, to correct a mistake. */
  recent: z.array(UsualCase).max(20),
});
export type PilotTimingsOverview = z.infer<typeof PilotTimingsOverview>;
