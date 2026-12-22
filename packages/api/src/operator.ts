import { nearReadyProfile, currentNearReadyProfile } from "./near-ready-profile";
import {
  evaluateCaseNearReady,
  nearReadyEvent,
  recordIntegrationRequested,
  recordNearReadyFinal,
} from "./near-ready";
import { latestNearReady } from "./near-ready-view";
import { nearReadyPrioritySql, queuePrioritySql } from "./copilot-queue";
import {
  and,
  asc,
  eq,
  desc,
  gt,
  lt,
  or,
  ilike,
  isNotNull,
  isNull,
  sql,
  count,
  gte,
  inArray,
} from "drizzle-orm";
import {
  buildHousehold,
  calendarDate,
  operatorLastNameKey,
  parseTaxCode,
  queueWaitCutoff,
  queueWaitDays,
  taxCodeErrors,
  withRequestLabels,
} from "@avanti/core";
import { enqueueCitizen, scheduleNotificationDelivery } from "./notifications";
import { observeAi } from "./operational-telemetry";
import {
  cases,
  offices,
  operators,
  checklistReviews,
  documents,
  messages,
  events,
  settings,
  nearReadyEvaluations,
} from "@avanti/db";
import {
  CaseListQuery,
  CreateCaseRequest,
  UpdateCaseRequest,
  UpdateMemberRequest,
  MemberInput,
  ReviewChecklistItemRequest,
  RequestFromCitizenRequest,
  ExportFormat,
  MetricsQuery,
  CaseStatus,
  Id,
  DsuSheetResponse,
  RegenerateLinkResponse,
} from "@avanti/contracts";
import { body, parse, type App, type Services } from "./context";
import {
  caseById,
  dossierView,
  citizenView,
  caseListViews,
  caseListColumns,
  audit,
  iso,
  minutes,
  type CaseRow,
} from "./dossier";
import { createCase, download } from "./citizen";
import { completeAtDesk } from "./desk";
import { announceReceived, recordReceived, type Received } from "./submission";
import { ApiFailure, hashToken, newToken, notFound } from "./security";
import { scheduleDocumentRecovery } from "./document-analysis";
import { calculateMetrics, metricsRange } from "./operator-metrics";

import { assertCaseVersion, markOperatorWork, nextCaseUpdate } from "./case-version";
import { recordTimingStatus } from "./pilot-timings";
import { lockOperatorAccess } from "./operator-access";
import { idempotent, remember, replayOf, type IdempotentResult } from "./idempotency";

const transitions: Record<CaseRow["status"], CaseRow["status"][]> = {
  // Completed at the desk for someone without a phone: the interview must be finished.
  intake: ["in_review", "closed"],
  submitted: ["in_review", "closed"],
  in_review: ["needs_citizen", "ready", "closed"],
  needs_citizen: ["in_review", "closed"],
  ready: ["in_review", "closed"],
  closed: ["in_review"],
};
/** The words of a queue search, at most 8 (a pasted paragraph must not become 50 conditions). */
export function searchWords(q: string | undefined): string[] {
  return (q ?? "").split(/\s+/u).filter(Boolean).slice(0, 8);
}
const emptyCounts = () =>
  Object.fromEntries(CaseStatus.options.map((status) => [status, 0])) as Record<
    CaseRow["status"],
    number
  >;
export function mountOperatorRoutes(app: App, s: Services) {
  const profile = nearReadyProfile(s.ai);
  app.get("/cases", async (c) => {
    const query = parse(CaseListQuery, c.req.query());
    const operator = c.get("operator");
    const filters = [eq(cases.organizationId, operator.organizationId)];
    const priorityFilter = query.ai
      ? eq(queuePrioritySql(profile, s.clock()), query.ai)
      : undefined;
    if (query.practiceId) filters.push(eq(cases.practiceId, query.practiceId));
    if (query.officeId) filters.push(eq(cases.officeId, query.officeId));
    if (query.assignee === "none") filters.push(sql`${cases.assigneeId} is null`);
    else if (query.assignee)
      filters.push(eq(cases.assigneeId, query.assignee === "me" ? operator.id : query.assignee));
    // Every word must appear, in any order: «Rossi Mario» finds Mario Rossi, as desks write it,
    // and a double space or a stray one at the end changes nothing.
    for (const word of searchWords(query.q)) {
      const term = `%${word.replace(/[\\%_]/g, "\\$&")}%`;
      filters.push(
        or(
          ilike(cases.reference, term),
          sql`coalesce(${cases.contact}->>'firstName','') || ' ' || coalesce(${cases.contact}->>'lastName','') ilike ${term}`,
        )!,
      );
    }
    const nearReadyFilter = and(
      query.status ? eq(cases.status, query.status) : undefined,
      nearReadyPrioritySql(profile, s.clock()),
    );
    const now = s.clock();
    const waitCutoff = queueWaitCutoff(now);
    const overdueFilter = and(
      eq(cases.status, "submitted"),
      isNull(cases.assigneeId),
      sql`${cases.submittedAt} <= ${waitCutoff.toISOString()}`,
    );
    const totals = await s.db
      .select({
        status: cases.status,
        total: priorityFilter
          ? sql<number>`count(*) filter (where ${priorityFilter})`.mapWith(Number)
          : count(),
        nearReadyTotal: sql<number>`count(*) filter (where ${nearReadyFilter})`.mapWith(Number),
        overdueTotal:
          sql<number>`count(*) filter (where ${and(overdueFilter, priorityFilter)})`.mapWith(
            Number,
          ),
      })
      .from(cases)
      .where(and(...filters))
      .groupBy(cases.status);
    if (priorityFilter) filters.push(priorityFilter);
    const counts = emptyCounts();
    for (const t of totals) counts[t.status] = t.total;
    if (query.status) filters.push(eq(cases.status, query.status));
    const erasureSort = query.erasure === "requested";
    if (erasureSort) filters.push(isNotNull(cases.erasureRequestedAt));
    const sort = erasureSort ? "erasure" : query.sort;
    const waitingSort = sort === "waiting";
    if (query.cursor) {
      const cursor = decodeCursor(query.cursor, sort);
      // Ascending order keeps never-submitted cases (null) last, matching the index.
      filters.push(
        erasureSort
          ? or(
              gt(cases.erasureRequestedAt, cursor.at!),
              and(eq(cases.erasureRequestedAt, cursor.at!), gt(cases.id, cursor.id)),
            )!
          : waitingSort
            ? cursor.at === null
              ? and(isNull(cases.submittedAt), gt(cases.id, cursor.id))!
              : or(
                  gt(cases.submittedAt, cursor.at),
                  and(eq(cases.submittedAt, cursor.at), gt(cases.id, cursor.id)),
                  isNull(cases.submittedAt),
                )!
            : or(
                lt(cases.updatedAt, cursor.at!),
                and(eq(cases.updatedAt, cursor.at!), lt(cases.id, cursor.id)),
              )!,
      );
    }
    const rows = await s.db
      .select({
        ...caseListColumns,
        aiPriority: queuePrioritySql(profile, s.clock()).as("ai_priority"),
      })
      .from(cases)
      .where(and(...filters))
      .orderBy(
        ...(erasureSort
          ? [asc(cases.erasureRequestedAt), asc(cases.id)]
          : waitingSort
            ? [asc(cases.submittedAt), asc(cases.id)]
            : [desc(cases.updatedAt), desc(cases.id)]),
      )
      .limit(query.limit + 1);
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    const views = await caseListViews(s.db, page, now);
    const items = views.map((item) => ({
      ...item,
      waiting:
        item.status === "submitted" && !item.assignee && item.submittedAt
          ? {
              since: item.submittedAt,
              days: queueWaitDays(new Date(item.submittedAt), now),
              overdue: Date.parse(item.submittedAt) <= waitCutoff.getTime(),
            }
          : null,
    }));
    const cursorAt = (row: NonNullable<typeof last>) =>
      erasureSort
        ? iso(row.erasureRequestedAt!)
        : waitingSort
          ? row.submittedAt
            ? iso(row.submittedAt)
            : null
          : iso(row.updatedAt);
    // Whatever the desk is filtering, an open request (a one-month legal deadline) stays counted.
    const [erasureOpen] = await s.db
      .select({ total: count() })
      .from(cases)
      .where(
        and(eq(cases.organizationId, operator.organizationId), isNotNull(cases.erasureRequestedAt)),
      );
    return c.json({
      items,
      counts,
      priorityCounts: { near_ready: totals.reduce((sum, t) => sum + t.nearReadyTotal, 0) },
      waitingOverdue: totals.reduce((sum, t) => sum + t.overdueTotal, 0),
      erasureRequests: erasureOpen?.total ?? 0,
      nextCursor:
        rows.length > query.limit && last
          ? Buffer.from(
              JSON.stringify({
                at: cursorAt(last),
                id: last.id,
                ...(sort === "updated" ? {} : { sort }),
              }),
            ).toString("base64url")
          : null,
    });
  });
  app.post("/cases", async (c) => {
    const input = await body(c, CreateCaseRequest);
    const operator = c.get("operator");
    const [office] = await s.db
      .select()
      .from(offices)
      .where(
        and(eq(offices.id, input.officeId), eq(offices.organizationId, operator.organizationId)),
      )
      .limit(1);
    if (!office) throw notFound();
    const { row, token } = await s.db.transaction(async (tx) => {
      await lockOperatorAccess(tx, c, s);
      const created = await createCase(
        tx,
        office,
        { ...input, contact: input.citizen },
        s.clock(),
        "operator",
        operator.id,
      );
      await audit(tx, created.row, "operator", "case.link_created", s.clock(), operator.id);
      return created;
    });
    return c.json(
      {
        case: {
          ...(await dossierView(s.db, row, s.clock(), operator.id, profile)),
          citizenLink: `${s.publicUrl.replace(/\/$/, "")}/pratica/${token}`,
        },
        citizenLink: `${s.publicUrl.replace(/\/$/, "")}/pratica/${token}`,
      },
      201,
    );
  });
  app.get("/cases/:id", async (c) => {
    const operator = c.get("operator");
    const row = await caseById(s.db, c.req.param("id"), operator.organizationId);
    let view = await dossierView(s.db, row, s.clock(), operator.id, profile);
    if (!view.nearReady) {
      await evaluateCaseNearReady(s, row);
      view = await dossierView(s.db, row, s.clock(), operator.id, profile);
    }
    await s.db.transaction(async (tx) => {
      if (view.nearReady?.evaluationId && !view.nearReady.blindReviewRequired) {
        const current = await caseById(tx, row.id, row.organizationId, true);
        assertCaseVersion(current, row.updatedAt);
        const evaluation = await latestNearReady(tx, row.id);
        if (evaluation) {
          if (
            ["suggested", "accepted", "shadow"].includes(evaluation.state) &&
            !currentNearReadyProfile(evaluation.snapshot, profile, s.clock())
          ) {
            await tx
              .update(nearReadyEvaluations)
              .set({ state: "withdrawn", currentVersion: current.contentVersion })
              .where(eq(nearReadyEvaluations.id, evaluation.id));
            await nearReadyEvent(tx, evaluation, "withdrawn", s.clock());
          }
          await nearReadyEvent(tx, evaluation, "viewed", s.clock(), operator.id);
        }
      }
      // Insert the audit after taking the case lock: its FK otherwise holds KEY
      // SHARE, and concurrent readers deadlock while upgrading to FOR UPDATE.
      await tx.insert(events).values(
        ["case.viewed", ...(view.dsuSheet ? ["dsu_sheet.viewed"] : [])].map((type) => ({
          id: crypto.randomUUID(),
          caseId: row.id,
          caseReference: row.reference,
          organizationId: row.organizationId,
          actor: "operator" as const,
          actorId: operator.id,
          type,
          at: s.clock().toISOString(),
          metadata: {},
        })),
      );
    });
    const seen = view.messages.filter((m) => m.role === "citizen").map((m) => m.id);
    if (seen.length)
      await s.db
        .update(messages)
        .set({ operatorReadAt: s.clock().toISOString() })
        .where(and(eq(messages.caseId, row.id), inArray(messages.id, seen)));
    scheduleDocumentRecovery(s, row.id);
    return c.json(view);
  });
  app.post("/cases/:id/link", async (c) => {
    const id = parse(Id, c.req.param("id"));
    const operator = c.get("operator");
    const token = newToken();
    const row = await s.db.transaction(async (tx) => {
      await lockOperatorAccess(tx, c, s);
      const [current] = await tx
        .select()
        .from(cases)
        .where(and(eq(cases.id, id), eq(cases.organizationId, operator.organizationId)))
        .for("update");
      if (!current) {
        const [deleted] = await tx
          .select({ id: events.id })
          .from(events)
          .where(
            and(eq(events.deletedCaseId, id), eq(events.organizationId, operator.organizationId)),
          )
          .limit(1);
        if (deleted)
          throw new ApiFailure(
            "conflict",
            409,
            "La pratica è cancellata: non puoi rigenerare il link.",
          );
        throw notFound();
      }
      if (current.status === "closed")
        throw new ApiFailure("conflict", 409, "La pratica è chiusa: non puoi rigenerare il link.");
      const [config] = await tx
        .select()
        .from(settings)
        .where(eq(settings.organizationId, operator.organizationId));
      const now = s.clock();
      await markOperatorWork(tx);
      const [updated] = await tx
        .update(cases)
        .set({
          tokenHash: hashToken(token),
          expiresAt: new Date(now.getTime() + (config?.linkDays ?? 60) * 86400000).toISOString(),
          updatedAt: nextCaseUpdate(current, now),
        })
        .where(eq(cases.id, current.id))
        .returning();
      if (!updated) throw notFound();
      await audit(tx, updated, "operator", "case.link_regenerated", now, operator.id);
      return updated;
    });
    return c.json(
      RegenerateLinkResponse.parse({
        url: `${s.publicUrl.replace(/\/$/, "")}/pratica/${token}`,
        expiresAt: iso(row.expiresAt),
      }),
    );
  });
  app.get("/cases/:id/dsu-sheet", async (c) => {
    const operator = c.get("operator");
    const id = parse(Id, c.req.param("id"));
    const row = await caseById(s.db, id, operator.organizationId);
    const dossier = await dossierView(s.db, row, s.clock(), operator.id, profile);
    const sheet = DsuSheetResponse.parse(dossier.dsuSheet);
    await audit(s.db, row, "operator", "dsu_sheet.viewed", s.clock(), operator.id);
    return c.json(sheet);
  });
  app.patch("/cases/:id", async (c) => {
    const { expectedUpdatedAt, ...input } = await body(c, UpdateCaseRequest);
    const operator = c.get("operator");
    let notificationId: string | undefined;
    let received: Received | undefined;
    const row = await s.db.transaction(async (tx) => {
      await lockOperatorAccess(tx, c, s);
      const current = await caseById(tx, c.req.param("id"), operator.organizationId, true);
      assertCaseVersion(current, expectedUpdatedAt);
      if (input.assigneeId) {
        const [assignee] = await tx
          .select()
          .from(operators)
          .where(
            and(
              eq(operators.id, input.assigneeId),
              eq(operators.organizationId, operator.organizationId),
            ),
          );
        if (!assignee) throw notFound();
      }
      if (
        input.status &&
        input.status !== current.status &&
        !transitions[current.status].includes(input.status)
      )
        throw new ApiFailure("conflict", 409, "Passaggio di stato non consentito.");
      if (input.status === "ready") {
        const view = await citizenView(tx, current, s.clock(), "it", true);
        if (
          !current.practiceId ||
          view.nextQuestion ||
          view.findings.some((f) => f.severity === "blocker") ||
          view.checklist.some((i) => i.required && i.status !== "verified" && i.status !== "waived")
        )
          throw new ApiFailure(
            "conflict",
            409,
            "Verifica tutte le voci obbligatorie prima di segnare il fascicolo pronto.",
          );
      }
      const now = s.clock();
      // The ready transition itself advances the version. Judge the dossier that
      // was checked above, while it is still current under the case lock.
      if (input.status === "ready" && current.status !== "ready")
        await recordNearReadyFinal(tx, current, now, operator.id, true);
      const desk =
        current.status === "intake" && input.status === "in_review"
          ? await completeAtDesk(tx, current, now)
          : null;
      // Entering the queue is new content to judge, as when the citizen sends the case.
      if (!desk) await markOperatorWork(tx);
      const [updated] = await tx
        .update(cases)
        .set({
          ...input,
          ...(desk ? { contact: desk.contact, submittedAt: desk.submittedAt } : {}),
          ...(input.status && input.status !== current.status ? { citizenRequestId: null } : {}),
          ...(input.status === "closed" ? { expiresAt: now.toISOString() } : {}),
          ...(input.status && input.status !== current.status
            ? { closedAt: input.status === "closed" ? now.toISOString() : null }
            : {}),
          ...(input.status === "in_review" && !current.reviewStartedAt
            ? { reviewStartedAt: now.toISOString() }
            : {}),
          ...(input.status === "ready" && current.status !== "ready"
            ? { reviewCompletedAt: now.toISOString() }
            : {}),
          updatedAt: nextCaseUpdate(current, now),
        })
        .where(and(eq(cases.id, current.id), eq(cases.organizationId, operator.organizationId)))
        .returning();
      if (!updated) throw notFound();
      if (input.status === "ready" && current.status !== "ready") {
        notificationId = await enqueueCitizen(tx, s, updated, "citizen_ready");
        await audit(tx, updated, "operator", "review.completed", now, operator.id, {
          durationMinutes: minutes(updated.reviewStartedAt, updated.reviewCompletedAt),
        });
      }
      if (desk) {
        await audit(tx, updated, "operator", "case.submitted", now, operator.id, {
          blockers: desk.blockers,
          first: current.submittedAt === null,
        });
        if (current.submittedAt === null) received = await recordReceived(tx, s, updated);
      }
      if (input.status === "in_review" && current.status !== "in_review")
        await audit(
          tx,
          updated,
          "operator",
          current.status === "closed" ? "case.reopened" : "review.started",
          now,
          operator.id,
        );
      if (input.status && input.status !== current.status && input.status !== "in_review") {
        const eventType = current.status === "closed" ? "case.reopened" : `case.${input.status}`;
        await audit(tx, updated, "operator", eventType, now, operator.id);
      }
      await recordTimingStatus(tx, current, updated, now);
      if (input.assigneeId !== undefined && input.assigneeId !== current.assigneeId)
        await audit(tx, updated, "operator", "case.assigned", now, operator.id);
      if (input.internalNotes !== undefined)
        await audit(tx, updated, "operator", "case.note_updated", now, operator.id);
      return updated;
    });
    scheduleNotificationDelivery(s, notificationId);
    if (received) await announceReceived(s, row, received);
    return c.json(await dossierView(s.db, row, s.clock(), operator.id, profile));
  });
  // The operator completes a member for the DSU. The fiscal code is personal data: it is
  // validated here, stored in the household answer and never written to logs or the audit.
  app.patch("/cases/:id/members/:memberId", async (c) => {
    const { expectedUpdatedAt, ...input } = await body(c, UpdateMemberRequest);
    const id = parse(Id, c.req.param("id"));
    const memberId = parse(Id, c.req.param("memberId"));
    const operator = c.get("operator");
    const row = await s.db.transaction(async (tx) => {
      await lockOperatorAccess(tx, c, s);
      const current = await caseById(tx, id, operator.organizationId, true);
      assertCaseVersion(current, expectedUpdatedAt);
      if (current.status === "closed")
        throw new ApiFailure("conflict", 409, "La pratica è chiusa: riaprila per modificarla.");
      const household = buildHousehold(current.answers);
      const stored = Array.isArray(current.answers.members) ? current.answers.members : [];
      // buildHousehold skips entries that no longer parse: map its ids back to stored positions.
      let valid = -1;
      const position = stored.findIndex(
        (entry) => MemberInput.safeParse(entry).success && household[++valid]?.id === memberId,
      );
      const original = MemberInput.safeParse(stored[position]);
      if (position < 0 || !original.success) throw notFound();
      const now = s.clock();
      const member: MemberInput = { ...original.data };
      if (input.taxCode === null) delete member.taxCode;
      else if (input.taxCode !== undefined) {
        const result = parseTaxCode(input.taxCode, calendarDate(now), member.birthYear);
        if (!result.ok)
          throw new ApiFailure("bad_request", 400, taxCodeErrors[result.error], {
            taxCode: taxCodeErrors[result.error],
          });
        member.taxCode = result.data.code;
      }
      const answers = { ...current.answers };
      if (input.lastName === null) {
        delete member.lastName;
        delete answers[operatorLastNameKey(memberId)];
      } else if (input.lastName !== undefined) {
        member.lastName = input.lastName;
        answers[operatorLastNameKey(memberId)] = input.lastName;
      }
      answers.members = stored.map((entry, index) =>
        index === position ? MemberInput.parse(member) : entry,
      ) as MemberInput[];
      await markOperatorWork(tx);
      const [updated] = await tx
        .update(cases)
        .set({ answers, updatedAt: nextCaseUpdate(current, now) })
        .where(and(eq(cases.id, current.id), eq(cases.organizationId, operator.organizationId)))
        .returning();
      if (!updated) throw notFound();
      await audit(tx, updated, "operator", "household.member_updated", now, operator.id, {
        taxCode: input.taxCode !== undefined,
        lastName: input.lastName !== undefined,
      });
      return updated;
    });
    return c.json(await dossierView(s.db, row, s.clock(), operator.id, profile));
  });
  app.post("/cases/:id/checklist/:itemId/review", async (c) => {
    const input = await body(c, ReviewChecklistItemRequest);
    const operator = c.get("operator");
    const row = await s.db.transaction(async (tx) => {
      await lockOperatorAccess(tx, c, s);
      const current = await caseById(tx, c.req.param("id"), operator.organizationId, true);
      assertCaseVersion(current, input.expectedUpdatedAt);
      if (!["in_review", "needs_citizen"].includes(current.status))
        throw new ApiFailure(
          "conflict",
          409,
          "Apri il fascicolo in revisione prima di verificare le voci.",
        );
      const view = await citizenView(tx, current, s.clock(), "it", true);
      const item = view.checklist.find((i) => i.id === c.req.param("itemId"));
      if (!item) throw notFound();
      if (
        input.decision === "verified" &&
        view.documents.some(
          (document) => item.documentIds.includes(document.id) && document.status === "processing",
        )
      )
        throw new ApiFailure(
          "conflict",
          409,
          "Attendi la fine dell'analisi prima di verificare il documento.",
        );
      if (input.decision === "verified" && !item.documentIds.length)
        throw new ApiFailure("conflict", 409, "Carica il documento prima della verifica.");
      if ((input.decision === "rejected" || input.decision === "waived") && !input.note)
        throw new ApiFailure("bad_request", 400, "Spiega il motivo della decisione.");
      const predicate = and(
        eq(checklistReviews.caseId, current.id),
        eq(checklistReviews.itemId, item.id),
      );
      const reviewedAt = s.clock().toISOString();
      const attached = and(
        eq(documents.caseId, current.id),
        eq(documents.checklistItemId, item.id),
      );
      // A rejected file stays attached when the citizen uploads its replacement (the upload
      // clears the review): the mark keeps it out of what is handed to the CAF's software.
      if (input.decision === "rejected")
        await tx
          .update(documents)
          .set({ rejectedAt: reviewedAt })
          .where(and(attached, isNull(documents.rejectedAt)));
      // Undoing a decision on the item gives back every file it holds; the desk can reject again.
      if (input.decision === "reset")
        await tx.update(documents).set({ rejectedAt: null }).where(attached);
      if (input.decision === "reset") await tx.delete(checklistReviews).where(predicate);
      else
        await tx
          .insert(checklistReviews)
          .values({
            caseId: current.id,
            itemId: item.id,
            decision: input.decision,
            note: input.note ?? null,
            operatorId: operator.id,
            reviewedAt,
          })
          .onConflictDoUpdate({
            target: [checklistReviews.caseId, checklistReviews.itemId],
            set: {
              decision: input.decision,
              note: input.note ?? null,
              operatorId: operator.id,
              reviewedAt,
            },
          });
      await markOperatorWork(tx);
      const [updated] = await tx
        .update(cases)
        .set({ updatedAt: nextCaseUpdate(current, s.clock()) })
        .where(and(eq(cases.id, current.id), eq(cases.organizationId, operator.organizationId)))
        .returning();
      if (!updated) throw notFound();
      await audit(tx, updated, "operator", `checklist.${input.decision}`, s.clock(), operator.id);
      return updated;
    });
    return c.json(await dossierView(s.db, row, s.clock(), operator.id, profile));
  });
  app.post("/cases/:id/requests", async (c) => {
    const input = await body(c, RequestFromCitizenRequest);
    const operator = c.get("operator");
    let notificationId: string | undefined;
    const initial = await caseById(s.db, c.req.param("id"), operator.organizationId);
    // The version is a precondition, not what the operator asked: after the dossier refreshes
    // (a document finishing its analysis) the retry carries a newer one and is the same request.
    const { expectedUpdatedAt: _version, ...request } = input;
    const action = idempotent(
      s,
      c,
      { caseId: initial.id, actor: operator.id, route: "requests" },
      request,
    );
    // Replay only while that request is still the open one: once the citizen answered it, the
    // same items and words are a new request (checked again against the version).
    const stillOpen = (row: typeof initial) => (result: IdempotentResult) =>
      !result.requestedAt ||
      (row.status === "needs_citizen" &&
        row.citizenRequestedAt !== null &&
        iso(row.citizenRequestedAt) === result.requestedAt);
    // The retry carries the version the first attempt advanced: answer before comparing it.
    if (await replayOf(s.db, action, s.clock(), { holds: stillOpen(initial) }))
      return c.json(await dossierView(s.db, initial, s.clock(), operator.id, profile));
    assertCaseVersion(initial, input.expectedUpdatedAt);
    const translated = await observeAi(s, initial, () =>
      s.ai.translate(input.message, initial.language),
    );
    const row = await s.db.transaction(async (tx) => {
      await lockOperatorAccess(tx, c, s);
      const current = await caseById(tx, initial.id, operator.organizationId, true);
      if (await replayOf(tx, action, s.clock(), { holds: stillOpen(current) })) return current;
      assertCaseVersion(current, input.expectedUpdatedAt);
      if (current.language !== initial.language) {
        throw new ApiFailure(
          "conflict",
          409,
          "La lingua del cittadino è cambiata. Riprova la richiesta.",
        );
      }
      if (!["in_review", "needs_citizen"].includes(current.status))
        throw new ApiFailure(
          "conflict",
          409,
          "Apri il fascicolo in revisione prima di chiedere un'integrazione.",
        );
      const view = await citizenView(tx, current, s.clock(), "it", true);
      if (input.checklistItemIds.some((id) => !view.checklist.some((i) => i.id === id)))
        throw notFound();
      const localized = await citizenView(tx, current, s.clock());
      const selected = localized.checklist.filter((item) =>
        input.checklistItemIds.includes(item.id),
      );
      if (selected.length)
        await tx
          .insert(checklistReviews)
          .values(
            selected.map((item) => ({
              caseId: current.id,
              itemId: item.id,
              decision: "rejected" as const,
              note: input.message,
              operatorId: operator.id,
              reviewedAt: s.clock().toISOString(),
            })),
          )
          .onConflictDoUpdate({
            target: [checklistReviews.caseId, checklistReviews.itemId],
            set: {
              decision: "rejected",
              note: input.message,
              operatorId: operator.id,
              reviewedAt: s.clock().toISOString(),
            },
          });
      await tx.insert(messages).values({
        id: crypto.randomUUID(),
        caseId: current.id,
        role: "operator",
        text: withRequestLabels(translated.text, selected),
        originalText: withRequestLabels(
          input.message,
          view.checklist.filter((item) => input.checklistItemIds.includes(item.id)),
        ),
        createdAt: s.clock().toISOString(),
      });
      // Optional items or a bare message do not make the delivered dossier incomplete.
      if (view.checklist.some((item) => item.required && input.checklistItemIds.includes(item.id)))
        await recordIntegrationRequested(tx, current, s.clock(), operator.id);
      await markOperatorWork(tx);
      const requestedAt = s.clock().toISOString();
      const [updated] = await tx
        .update(cases)
        .set({
          status: "needs_citizen",
          updatedAt: nextCaseUpdate(current, s.clock()),
          citizenRequestId: crypto.randomUUID(),
          citizenRequestedAt: requestedAt,
          citizenRemindersQueued: 0,
          citizenReminderSentAt: null,
        })
        .where(and(eq(cases.id, current.id), eq(cases.organizationId, operator.organizationId)))
        .returning();
      if (!updated) throw notFound();
      await audit(tx, updated, "operator", "case.requested", s.clock(), operator.id, {
        itemsCount: input.checklistItemIds.length,
        heuristic: translated.engine === "heuristic",
      });
      notificationId = await enqueueCitizen(tx, s, updated, "citizen_request", selected);
      await remember(tx, action, s.clock(), { requestedAt });
      return updated;
    });
    scheduleNotificationDelivery(s, notificationId);
    if (translated.engine) c.header("X-Avanti-Engine", translated.engine);
    return c.json(await dossierView(s.db, row, s.clock(), operator.id, profile));
  });
  app.get("/cases/:id/export", async (c) => {
    const format = parse(ExportFormat, c.req.query("format") ?? "json");
    const operator = c.get("operator");
    const row = await caseById(s.db, c.req.param("id"), operator.organizationId);
    const dossier = await dossierView(s.db, row, s.clock(), operator.id, profile);
    c.header("Content-Disposition", `attachment; filename="${row.reference}.${format}"`);
    if (format === "json") {
      await audit(s.db, row, "operator", "case.exported", s.clock(), operator.id);
      return c.json(dossier);
    }
    const { exportPdf } = await import("./export");
    const bytes = await exportPdf(dossier);
    await audit(s.db, row, "operator", "case.exported", s.clock(), operator.id);
    c.header("Content-Type", "application/pdf");
    return c.body(Buffer.from(bytes));
  });
  app.get("/cases/:id/documents/:docId/file", async (c) => {
    const operator = c.get("operator");
    const row = await caseById(s.db, c.req.param("id"), operator.organizationId);
    return download(c, s, row, c.req.param("docId"));
  });
  app.get("/metrics", async (c) => {
    const q = parse(MetricsQuery, c.req.query());
    const { start, end } = metricsRange(q.from, q.to);
    const org = c.get("operator").organizationId;
    const completedInRange = sql`exists (select 1 from ${events} where ${events.caseId} = ${cases.id} and ${events.organizationId} = ${org} and ${events.type} = 'review.completed' and ${events.at} >= ${start.toISOString()}::timestamptz and ${events.at} < ${end.toISOString()}::timestamptz)`;
    const submittedInRange = and(
      gte(cases.submittedAt, start.toISOString()),
      lt(cases.submittedAt, end.toISOString()),
    );
    const rows = await s.db
      .select({
        id: cases.id,
        createdAt: cases.createdAt,
        submittedAt: cases.submittedAt,
        practiceId: cases.practiceId,
        language: cases.language,
        firstSubmissionComplete: cases.firstSubmissionComplete,
        reviewStartedAt: cases.reviewStartedAt,
      })
      .from(cases)
      .where(
        and(
          eq(cases.organizationId, org),
          q.officeId ? eq(cases.officeId, q.officeId) : undefined,
          or(
            and(gte(cases.createdAt, start.toISOString()), lt(cases.createdAt, end.toISOString())),
            submittedInRange,
            completedInRange,
          ),
        ),
      );
    const ev = await s.db
      .select({
        caseId: events.caseId,
        type: events.type,
        at: events.at,
        metadata: events.metadata,
      })
      .from(events)
      .innerJoin(cases, eq(events.caseId, cases.id))
      .where(
        and(
          eq(events.organizationId, org),
          eq(cases.organizationId, org),
          q.officeId ? eq(cases.officeId, q.officeId) : undefined,
          lt(events.at, end.toISOString()),
          or(
            and(eq(events.type, "review.completed"), gte(events.at, start.toISOString())),
            and(sql`${events.type} in ('case.requested', 'citizen.requested')`, submittedInRange),
          ),
        ),
      );
    const [config] = await s.db.select().from(settings).where(eq(settings.organizationId, org));
    return c.json(calculateMetrics(q.from, q.to, rows, ev, config?.baselineMinutesPerCase ?? null));
  });
}

function decodeCursor(cursor: string, sort: "updated" | "waiting" | "erasure") {
  try {
    if (cursor.length > 300) throw new Error("Invalid cursor");
    const value: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString());
    if (
      typeof value !== "object" ||
      !value ||
      !("at" in value) ||
      !("id" in value) ||
      (typeof value.at !== "string" && !(sort === "waiting" && value.at === null)) ||
      typeof value.id !== "string" ||
      value.id.length > 64 ||
      (typeof value.at === "string" && !Number.isFinite(Date.parse(value.at))) ||
      ("sort" in value ? value.sort : "updated") !== sort
    )
      throw new Error("Invalid cursor");
    return {
      at: typeof value.at === "string" ? new Date(value.at).toISOString() : null,
      id: value.id,
    };
  } catch {
    throw new ApiFailure("bad_request", 400, "Pagina non valida.");
  }
}
