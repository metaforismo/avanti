import { and, count, desc, eq, gte, isNotNull, lt, lte, sql } from "drizzle-orm";
import { cases, offices, pilotTimings, settings, type Database } from "@avanti/db";
import {
  AddCaseTimeRequest,
  CaseFirstVisitRequest,
  CreateUsualCaseRequest,
  Id,
  PILOT_MAX_MINUTES,
  PilotTimingsOverview,
  SetCaseTimeRequest,
  type CaseTiming,
  type UsualCase,
} from "@avanti/contracts";
import type { z } from "zod";
import { body, parse, type App, type Services } from "./context";
import { caseById, type CaseRow } from "./dossier";
import { lockOperatorAccess } from "./operator-access";
import { ApiFailure, notFound } from "./security";
import {
  PILOT_MINIMUM_SAMPLE,
  PILOT_PRACTICE,
  closedMonths,
  isMonthClosed,
  monthOf,
  weekOf,
  type PilotRegister,
  type PilotTimingRow,
} from "./pilot-timing-stats";

/** The pilot ends in March: a year is time to read it again, then the rows go. */
export const PILOT_TIMINGS_RETENTION_WEEKS = 52;
const OVERVIEW_WEEKS = 13;
const MAX_SECONDS = PILOT_MAX_MINUTES * 60;

type Row = typeof pilotTimings.$inferSelect;

export async function pilotTimingsEnabled(db: Database, organizationId: string) {
  const [row] = await db
    .select({ enabled: settings.pilotTimings })
    .from(settings)
    .where(eq(settings.organizationId, organizationId));
  return row?.enabled ?? false;
}
async function requireEnabled(db: Database, organizationId: string) {
  if (!(await pilotTimingsEnabled(db, organizationId)))
    throw new ApiFailure("conflict", 409, "Il registro dei tempi è spento.");
}

/** What a row says about its case, as it stands: finished only once the case is closed. */
function closure(row: CaseRow, answered: boolean) {
  return row.status === "closed" && row.closedAt
    ? {
        // «Pronta» was reached, or the operator said how the appointment went: the case was
        // worked to the end. Otherwise it was dropped, and its time is not a case's time.
        outcome: row.reviewCompletedAt || answered ? ("worked" as const) : ("interrupted" as const),
        week: weekOf(new Date(row.closedAt)),
      }
    : { outcome: null, week: null };
}
const facts = (row: CaseRow) => ({
  officeId: row.officeId,
  practiceId: row.practiceId,
});
/**
 * A published month never changes again: if a case could still leave it or be corrected, the
 * report of yesterday and the one of today would differ by exactly that case.
 */
const published = (week: string | null | undefined, now: Date) =>
  !!week && isMonthClosed(monthOf(week), now);
const frozen = (row: CaseRow, stored: Pick<Row, "week"> | undefined, now: Date) =>
  published(stored?.week, now) || published(closure(row, false).week, now);

/** Always one row per case; `set` overwrites, the closure is brought up to date. */
async function writeCase(
  tx: Database,
  now: Date,
  row: CaseRow,
  values: Partial<Pick<Row, "seconds" | "source" | "completeAtFirst" | "missing">>,
) {
  const [existing] = await tx
    .select()
    .from(pilotTimings)
    .where(eq(pilotTimings.caseId, row.id))
    .for("update");
  if (frozen(row, existing, now))
    throw new ApiFailure(
      "conflict",
      409,
      "Il mese di questa pratica è già nel rapporto: tempo e risposta non cambiano più.",
    );
  const answered = (values.completeAtFirst ?? existing?.completeAtFirst ?? null) !== null;
  const set = { ...facts(row), ...values, ...closure(row, answered) };
  if (existing) await tx.update(pilotTimings).set(set).where(eq(pilotTimings.id, existing.id));
  else
    await tx.insert(pilotTimings).values({
      id: crypto.randomUUID(),
      organizationId: row.organizationId,
      path: "avanti",
      caseId: row.id,
      ...set,
    });
}

/**
 * Called inside the transaction that changes a case's status. Closing finishes its row, or adds
 * one without a time, so the report can say how many cases nobody timed. Reopening takes the row
 * back: the time spent again on the case is added to the time it already had. Once its month is
 * published the row stays as it was, and what happens to the case later is not measured.
 */
export async function recordTimingStatus(tx: Database, before: CaseRow, after: CaseRow, now: Date) {
  if (after.status === before.status || (after.status !== "closed" && before.status !== "closed"))
    return;
  const [existing] = await tx
    .select({ week: pilotTimings.week })
    .from(pilotTimings)
    .where(eq(pilotTimings.caseId, after.id));
  if (frozen(after, existing, now)) return;
  if (
    existing ||
    (after.status === "closed" && (await pilotTimingsEnabled(tx, after.organizationId)))
  )
    await writeCase(tx, now, after, {});
}

/** An open row is about a case that no longer exists; a finished one says nothing about it. */
export async function eraseOpenTiming(tx: Database, caseId: string) {
  await tx
    .delete(pilotTimings)
    .where(and(eq(pilotTimings.caseId, caseId), sql`${pilotTimings.outcome} is null`));
}
/** Whole months at a time: half a month gone would show, by subtraction, the half that left. */
export async function purgePilotTimings(db: Database, now: Date) {
  const oldest = monthOf(weekOf(now, PILOT_TIMINGS_RETENTION_WEEKS));
  await db.delete(pilotTimings).where(lt(pilotTimings.week, `${oldest}-01`));
}

/**
 * The finished rows of the closed months inside the period, for the whole CAF: what an office may
 * show depends on the others (see `release`). Never the case nor its reference: the report has no
 * use for them, so they do not leave the table.
 */
export async function pilotRegister(
  db: Database,
  organizationId: string,
  period: { from: string; to: string },
  now: Date,
): Promise<PilotRegister> {
  const { months, next } = closedMonths(period.from, period.to, now);
  const rows = await db
    .select({
      officeId: pilotTimings.officeId,
      path: pilotTimings.path,
      practiceId: pilotTimings.practiceId,
      seconds: pilotTimings.seconds,
      source: pilotTimings.source,
      completeAtFirst: pilotTimings.completeAtFirst,
      missing: pilotTimings.missing,
      outcome: pilotTimings.outcome,
      week: pilotTimings.week,
    })
    .from(pilotTimings)
    .where(
      and(
        eq(pilotTimings.organizationId, organizationId),
        isNotNull(pilotTimings.outcome),
        gte(pilotTimings.week, period.from),
        lte(pilotTimings.week, period.to),
      ),
    );
  return {
    enabled: await pilotTimingsEnabled(db, organizationId),
    rows: (rows as PilotTimingRow[]).filter((row) => months.includes(monthOf(row.week))),
    months,
    next,
  };
}

const usualView = (row: Row, now: Date): UsualCase => ({
  id: row.id,
  officeId: row.officeId,
  practiceId: row.practiceId!,
  completeAtFirst: row.completeAtFirst,
  missing: row.missing,
  week: row.week!,
  code: row.code,
  published: published(row.week, now),
});

/*
 * No write here enters the activity log, unlike the rest of the console. The log keeps the
 * operator's name and the instant: an entry per saved minute would rebuild, there, the record of
 * each person's working time that this register is designed not to hold.
 */
export function mountPilotTimings(app: App, s: Services) {
  app.get("/cases/:id/timing", async (c) => {
    const { id: operatorId, organizationId } = c.get("operator");
    const row = await caseById(s.db, parse(Id, c.req.param("id")), organizationId);
    await requireEnabled(s.db, organizationId);
    const [timing] = await s.db.select().from(pilotTimings).where(eq(pilotTimings.caseId, row.id));
    const final = frozen(row, timing, s.clock());
    const visible = !row.assigneeId || row.assigneeId === operatorId;
    return c.json({
      seconds: final || !visible || row.status === "closed" ? null : (timing?.seconds ?? null),
      visible,
      final,
      completeAtFirst: timing?.completeAtFirst ?? null,
    } satisfies CaseTiming);
  });
  const write = async (
    c: Parameters<typeof lockOperatorAccess>[1],
    change: (tx: Database, row: CaseRow) => Promise<void>,
  ) => {
    const id = parse(Id, c.req.param("id"));
    await s.db.transaction(async (tx) => {
      const operator = await lockOperatorAccess(tx, c, s);
      const row = await caseById(tx, id, operator.organizationId, true);
      await requireEnabled(tx, operator.organizationId);
      await change(tx, row);
    });
    return c.body(null, 204);
  };
  app.post("/cases/:id/timing", async (c) => {
    const { seconds } = await body(c, AddCaseTimeRequest);
    return write(c, async (tx, row) => {
      const [timing] = await tx.select().from(pilotTimings).where(eq(pilotTimings.caseId, row.id));
      await writeCase(tx, s.clock(), row, {
        seconds: Math.min(MAX_SECONDS, (timing?.seconds ?? 0) + seconds),
        source: timing?.source ?? "timer",
      });
    });
  });
  app.put("/cases/:id/timing", async (c) => {
    const { minutes } = await body(c, SetCaseTimeRequest);
    return write(c, (tx, row) =>
      writeCase(
        tx,
        s.clock(),
        row,
        minutes === null
          ? { seconds: null, source: null }
          : { seconds: minutes * 60, source: "manual" },
      ),
    );
  });
  app.put("/cases/:id/first-visit", async (c) => {
    const input = await body(c, CaseFirstVisitRequest);
    return write(c, (tx, row) => writeCase(tx, s.clock(), row, input));
  });

  app.get("/pilot-timings", async (c) => {
    const { organizationId } = c.get("operator");
    await requireEnabled(s.db, organizationId);
    const since = weekOf(s.clock(), OVERVIEW_WEEKS - 1);
    const mine = eq(pilotTimings.organizationId, organizationId);
    const totals = await s.db
      .select({
        path: pilotTimings.path,
        timed: count(pilotTimings.seconds),
        rows: count(),
        answered: count(pilotTimings.completeAtFirst),
      })
      .from(pilotTimings)
      .where(
        and(
          mine,
          eq(pilotTimings.practiceId, PILOT_PRACTICE),
          eq(pilotTimings.outcome, "worked"),
          gte(pilotTimings.week, since),
        ),
      )
      .groupBy(pilotTimings.path);
    const recent = await s.db
      .select()
      .from(pilotTimings)
      .where(and(mine, eq(pilotTimings.path, "abituale")))
      .orderBy(desc(pilotTimings.seq))
      .limit(20);
    const of = (path: Row["path"]) =>
      totals.find((total) => total.path === path) ?? { timed: 0, rows: 0, answered: 0 };
    const avanti = of("avanti");
    const usual = of("abituale");
    return c.json(
      PilotTimingsOverview.parse({
        practiceId: PILOT_PRACTICE,
        minimumSample: PILOT_MINIMUM_SAMPLE,
        since,
        avanti: {
          timed: avanti.timed,
          untimed: avanti.rows - avanti.timed,
          answered: avanti.answered,
        },
        abituale: { timed: usual.timed, answered: usual.answered },
        recent: recent.map((row) => usualView(row, s.clock())),
      }),
    );
  });
  app.post("/pilot-timings", async (c) => {
    const input = parseUsualCase(await c.req.json().catch(() => null));
    const created = await s.db.transaction(async (tx) => {
      const { organizationId } = await lockOperatorAccess(tx, c, s);
      await requireEnabled(tx, organizationId);
      const [office] = await tx
        .select({ id: offices.id })
        .from(offices)
        .where(and(eq(offices.id, input.officeId), eq(offices.organizationId, organizationId)));
      if (!office) throw notFound();
      const [row] = await tx
        .insert(pilotTimings)
        .values({
          id: crypto.randomUUID(),
          organizationId,
          officeId: office.id,
          path: "abituale",
          practiceId: input.practiceId,
          seconds: input.minutes * 60,
          source: input.source,
          completeAtFirst: input.completeAtFirst,
          missing: input.missing,
          outcome: "worked",
          week: weekOf(s.clock(), input.weeksAgo),
          code: input.code,
        })
        .returning();
      return row!;
    });
    return c.json(usualView(created, s.clock()), 201);
  });
  // Any operator of the CAF can remove a wrong row: the register does not know who wrote it.
  app.delete("/pilot-timings/:id", async (c) => {
    const id = parse(Id, c.req.param("id"));
    await s.db.transaction(async (tx) => {
      const { organizationId } = await lockOperatorAccess(tx, c, s);
      const [row] = await tx
        .select({ week: pilotTimings.week })
        .from(pilotTimings)
        .where(
          and(
            eq(pilotTimings.id, id),
            eq(pilotTimings.organizationId, organizationId),
            eq(pilotTimings.path, "abituale"),
          ),
        )
        .for("update");
      if (!row) throw notFound();
      if (published(row.week, s.clock()))
        throw new ApiFailure(
          "conflict",
          409,
          "Il mese di questo caso è già nel rapporto: non si toglie più.",
        );
      await tx.delete(pilotTimings).where(eq(pilotTimings.id, id));
    });
    return c.body(null, 204);
  });
}

/** The refusal of a name or a fiscal code says why, on the field that has it. */
function parseUsualCase(raw: unknown): z.output<typeof CreateUsualCaseRequest> {
  const result = CreateUsualCaseRequest.safeParse(raw);
  if (result.success) return result.data;
  const extra = result.error.issues.some((issue) => issue.code === "unrecognized_keys");
  if (result.error.issues.some((issue) => issue.path[0] === "code"))
    throw new ApiFailure(
      "bad_request",
      400,
      "Solo il numero interno della sede, come B-014: niente nomi né codici fiscali.",
      { code: "Solo il numero interno della sede, come B-014: niente nomi né codici fiscali." },
    );
  if (extra)
    throw new ApiFailure(
      "bad_request",
      400,
      "Il registro accetta solo pratica, minuti ed esito: nessun dato del cittadino.",
    );
  return parse(CreateUsualCaseRequest, raw);
}
