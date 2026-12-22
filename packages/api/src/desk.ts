import { and, desc, eq } from "drizzle-orm";
import {
  answerChanges,
  cases,
  checklistReviews,
  documents,
  events,
  storageDeletions,
  type Database,
} from "@avanti/db";
import {
  CaseInterview,
  Id,
  MemberInput,
  ReassignDocumentRequest,
  UpdateAnswersRequest,
  type AnswerChange,
  type AnswersPreview,
  type DeskChange,
} from "@avanti/contracts";
import {
  buildChecklist,
  buildHousehold,
  getPractice,
  getQuestions,
  operatorLastNameKey,
  readableAnswer,
  renewalPending,
  skipQuestion,
} from "@avanti/core";
import { assertCaseVersion, nextCaseUpdate } from "./case-version";
import { applyValidatedAnswer, assertStartable } from "./citizen-turn";
import { body, parse, type ApiContext, type App, type Services } from "./context";
import { openQuestions, pendingProposals } from "./conversation-state";
import { refreshConsistency, scheduleCopilot } from "./copilot";
import { uploadDocument } from "./document-upload";
import { audit, caseById, citizenView, dossierView, iso, type CaseRow } from "./dossier";
import { detachRemovedMembers } from "./household-cleanup";
import { idempotent, remember, replayOf } from "./idempotency";
import { recordIntegrationRequested } from "./near-ready";
import { nearReadyProfile } from "./near-ready-profile";
import { lockOperatorAccess } from "./operator-access";
import { ApiFailure, notFound } from "./security";
import { retryStorageDeletions } from "./storage-cleanup";
import { uploadRunning } from "./submission";

/*
 * The person at the desk with a folder of photocopies: the operator adds the files and corrects
 * the answers in their place. All of this is content, not review work, so none of it calls
 * `markOperatorWork`: a «quasi pronta» judged on the previous content is withdrawn.
 */

function assertOpen(row: CaseRow) {
  if (row.status === "closed")
    throw new ApiFailure("conflict", 409, "La pratica è chiusa: riaprila per modificarla.");
}

/** The interview in Italian, whatever language the citizen reads. */
export function deskInterview(row: CaseRow): CaseInterview {
  const questions = row.practiceId ? getQuestions(row.practiceId, row.answers, "it") : [];
  const open = new Set(openQuestions(row, "it").map((question) => question.id));
  return {
    updatedAt: iso(row.updatedAt),
    questions: questions.map((question) => ({
      question,
      // A renewal still to confirm shows last year's household to start from.
      value:
        open.has(question.id) && question.kind !== "members"
          ? null
          : (row.answers[question.id] ?? null),
    })),
  };
}

/** The case as it would be after the change. Pure: the preview and the write share it. */
export function applyDeskChange(row: CaseRow, change: DeskChange, now: Date): CaseRow {
  if (change.type === "contact") return { ...row, contact: change.contact };
  if (change.type === "practice") {
    if (row.practiceId)
      throw new ApiFailure(
        "conflict",
        409,
        "La pratica è già scelta. Per un’altra pratica aprine una nuova.",
      );
    assertStartable(change.practiceId);
    return { ...row, practiceId: change.practiceId, conversationProposals: [] };
  }
  const { practiceId } = row;
  if (!practiceId) throw new ApiFailure("conflict", 409, "Scegli prima la pratica.");
  const { questionId } = change;
  if (!getQuestions(practiceId, row.answers, "it").some((question) => question.id === questionId))
    throw new ApiFailure("conflict", 409, "Questa domanda non serve più. Ricarica il fascicolo.");
  let answers =
    change.type === "skip"
      ? skipQuestion(practiceId, row.answers, questionId, "it")
      : applyValidatedAnswer(practiceId, row.answers, questionId, change.value, "it", now);
  if (questionId === "members") answers = markSurnames(row.answers, answers);
  const members = MemberInput.array().safeParse(answers.members);
  const candidate: CaseRow = {
    ...row,
    answers,
    confirmedAnswers: [
      ...new Set([
        ...row.confirmedAnswers,
        questionId,
        // The list of people is also the answer to how many they are.
        ...(questionId === "members" ? ["household_count"] : []),
      ]),
    ].filter((id) => Object.hasOwn(answers, id)),
    editingQuestion:
      members.success &&
      typeof answers.household_count === "number" &&
      members.data.length !== answers.household_count
        ? "members"
        : row.editingQuestion === questionId || questionId === "members"
          ? null
          : row.editingQuestion,
    ...(row.renewalYear && renewalPending(row.answers) && !renewalPending(answers)
      ? { renewalHouseholdConfirmedAt: now.toISOString() }
      : {}),
  };
  return { ...candidate, conversationProposals: pendingProposals(candidate, now) };
}

/** A surname typed by the CAF is shown as such in the DSU sheet, as when it is completed there. */
function markSurnames(before: CaseRow["answers"], after: CaseRow["answers"]) {
  const known = new Map(buildHousehold(before).map((member) => [member.id, member]));
  const answers = { ...after };
  for (const member of buildHousehold(after)) {
    if (known.get(member.id)?.lastName === member.lastName) continue;
    if (member.lastName) answers[operatorLastNameKey(member.id)] = member.lastName;
    else delete answers[operatorLastNameKey(member.id)];
  }
  return answers;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** What a change did to the answers, dependent questions included, `first` on top. */
export function describeChanges(before: CaseRow, after: CaseRow, first?: string): AnswerChange[] {
  const changes: AnswerChange[] = [];
  if (before.practiceId !== after.practiceId && after.practiceId)
    changes.push({
      questionId: "practice",
      question: "Pratica",
      previous: before.practiceId && getPractice(before.practiceId, "it", before.answers).name,
      next: getPractice(after.practiceId, "it", after.answers).name,
    });
  const questions = (row: CaseRow) =>
    row.practiceId ? getQuestions(row.practiceId, row.answers, "it") : [];
  const old = new Map(questions(before).map((question) => [question.id, question]));
  const current = new Map(questions(after).map((question) => [question.id, question]));
  for (const id of new Set([...old.keys(), ...current.keys()])) {
    const [previous, next] = [before.answers[id], after.answers[id]];
    if (same(previous, next)) continue;
    const question = current.get(id) ?? old.get(id)!;
    if (question.kind === "members") {
      const people = (row: CaseRow, other: CaseRow) => {
        const known = buildHousehold(other.answers);
        return (
          buildHousehold(row.answers)
            .filter((member) => !known.some((entry) => same(entry, member)))
            .map(
              (member) =>
                readableAnswer([member], question, "it") +
                (member.birthYear ? `, ${member.birthYear}` : ""),
            )
            .join("; ") || null
        );
      };
      changes.push({
        questionId: id,
        question: "Persone del nucleo",
        previous: people(before, after),
        next: people(after, before),
      });
      continue;
    }
    const read = (value: typeof previous, asked = question) =>
      value === undefined ? null : readableAnswer(value, asked, "it") || "Non indicato";
    changes.push({
      questionId: id,
      question: question.prompt,
      previous: read(previous, old.get(id)),
      next: read(next),
    });
  }
  for (const [key, label] of contactFields) {
    const previous = before.contact?.[key] || null;
    const next = after.contact?.[key] || null;
    if (previous !== next)
      changes.push({ questionId: `contact_${key}`, question: label, previous, next });
  }
  return first
    ? changes.sort((a, b) => Number(b.questionId === first) - Number(a.questionId === first))
    : changes;
}
const contactFields = [
  ["firstName", "Nome"],
  ["lastName", "Cognome"],
  ["phone", "Telefono"],
  ["email", "Email"],
] as const;

function checklistEffect(
  before: CaseRow,
  after: CaseRow,
  storedDocs: Pick<typeof documents.$inferSelect, "checklistItemId">[] = [],
) {
  const list = (row: CaseRow) =>
    row.practiceId
      ? buildChecklist(row.practiceId, row.answers, buildHousehold(row.answers), "it")
      : [];
  const [old, current] = [list(before), list(after)];
  const missingFrom = (items: typeof old, others: typeof old) =>
    items
      .filter((item) => !others.some((other) => other.id === item.id))
      .map((item) => ({
        title: item.title,
        memberName: item.memberName,
        required: item.required,
        documents: storedDocs.filter((document) => document.checklistItemId === item.id).length,
      }));
  return { added: missingFrom(current, old), removed: missingFrom(old, current) };
}

function preview(before: CaseRow, after: CaseRow, change: DeskChange, docs: StoredDocs) {
  const open = new Set(openQuestions(before, "it").map((question) => question.id));
  return {
    updatedAt: iso(before.updatedAt),
    changes: describeChanges(before, after, "questionId" in change ? change.questionId : undefined),
    ...checklistEffect(before, after, docs),
    questions: openQuestions(after, "it")
      .filter((question) => !open.has(question.id))
      .map((question) => question.prompt),
    reopensReview: before.status === "ready",
  } satisfies AnswersPreview;
}
type StoredDocs = (typeof documents.$inferSelect)[];

/**
 * The desk supplied what it had asked the citizen for: nothing is waiting on them any more. A
 * request that named no document («ci richiami») is not answered by a file.
 */
async function requestSatisfied(tx: Database, row: CaseRow, now: Date) {
  const [request] = await tx
    .select({ metadata: events.metadata })
    .from(events)
    .where(and(eq(events.caseId, row.id), eq(events.type, "case.requested")))
    .orderBy(desc(events.at))
    .limit(1);
  if (!request?.metadata.itemsCount) return false;
  const view = await citizenView(tx, row, now, "it", true);
  return (
    !view.nextQuestion &&
    view.checklist.every(
      (item) => item.status !== "rejected" && !(item.required && item.status === "missing"),
    )
  );
}

/** Saves the content and moves the case where a desk edit leaves it. Caller holds the lock. */
async function advanceAtDesk(
  tx: Database,
  current: CaseRow,
  candidate: CaseRow,
  now: Date,
  operatorId: string,
): Promise<CaseRow> {
  const review =
    current.status === "submitted" ||
    current.status === "ready" ||
    (current.status === "needs_citizen" && (await requestSatisfied(tx, candidate, now)));
  const [updated] = await tx
    .update(cases)
    .set({
      practiceId: candidate.practiceId,
      answers: candidate.answers,
      contact: candidate.contact,
      confirmedAnswers: candidate.confirmedAnswers,
      editingQuestion: candidate.editingQuestion,
      conversationProposals: candidate.conversationProposals,
      renewalHouseholdConfirmedAt: candidate.renewalHouseholdConfirmedAt,
      ...(review
        ? {
            status: "in_review" as const,
            citizenRequestId: null,
            reviewStartedAt: current.reviewStartedAt ?? now.toISOString(),
          }
        : {}),
      updatedAt: nextCaseUpdate(current, now),
    })
    .where(and(eq(cases.id, current.id), eq(cases.organizationId, current.organizationId)))
    .returning();
  if (!updated) throw notFound();
  if (review) await audit(tx, updated, "operator", "review.started", now, operatorId);
  return updated;
}

async function storeChanges(
  tx: Database,
  row: CaseRow,
  actor: "citizen" | "operator",
  type: string,
  changes: AnswerChange[],
  now: Date,
  operatorId: string | null,
) {
  const eventId = await audit(tx, row, actor, type, now, operatorId, {
    answersCount: changes.length,
  });
  if (changes.length)
    await tx.insert(answerChanges).values(
      changes.map((change, position) => ({
        ...change,
        eventId,
        caseId: row.id,
        position,
        at: now.toISOString(),
      })),
    );
}

/**
 * The citizen, later, answers again something the desk had corrected: that must not pass in
 * silence. Reopening the question first clears it, so the value it had comes from the history.
 */
export async function recordOverwrites(tx: Database, before: CaseRow, after: CaseRow, now: Date) {
  const corrected = await tx
    .select()
    .from(answerChanges)
    .where(eq(answerChanges.caseId, after.id))
    .orderBy(answerChanges.at);
  if (!corrected.length || before.practiceId !== after.practiceId) return;
  const last = new Map(corrected.map((change) => [change.questionId, change.next]));
  const changes = describeChanges(before, after).flatMap((change) => {
    if (!last.has(change.questionId) || change.next === null) return [];
    const previous = change.previous ?? last.get(change.questionId) ?? null;
    return previous === change.next ? [] : [{ ...change, previous }];
  });
  if (changes.length) await storeChanges(tx, after, "citizen", "answer.edited", changes, now, null);
}

/**
 * «Completa allo sportello»: the interview was done here and the case enters review without the
 * citizen sending it. The same conditions as their «Invia», read by the operator.
 */
export async function completeAtDesk(tx: Database, current: CaseRow, now: Date) {
  if (await uploadRunning(tx, current, now))
    throw new ApiFailure("conflict", 409, "Attendi la fine del caricamento dei documenti.");
  const view = await citizenView(tx, current, now, "it", true);
  if (!current.practiceId || view.nextQuestion)
    throw new ApiFailure("conflict", 409, "Completa le domande prima di iniziare la revisione.");
  const applicant = view.household.find((member) => member.role === "richiedente");
  const firstName = current.contact?.firstName ?? applicant?.firstName;
  if (!firstName)
    throw new ApiFailure("conflict", 409, "Scrivi il nome del cittadino prima di continuare.");
  return {
    contact: {
      ...current.contact,
      firstName,
      ...(current.contact?.lastName || applicant?.lastName
        ? { lastName: current.contact?.lastName ?? applicant!.lastName }
        : {}),
    },
    submittedAt: current.submittedAt ?? now.toISOString(),
    blockers: view.findings.filter((finding) => finding.severity === "blocker").length,
  };
}

export function mountDeskRoutes(app: App, s: Services) {
  const profile = nearReadyProfile(s.ai);
  const dossier = (c: ApiContext, row: CaseRow) =>
    dossierView(s.db, row, s.clock(), c.get("operator").id, profile);
  const caseOf = (c: ApiContext) =>
    caseById(s.db, parse(Id, c.req.param("id")), c.get("operator").organizationId);
  /** Authorisation, then the case: the lock order of every operator write. */
  const locked = async (tx: Database, c: ApiContext, id: string) => {
    await lockOperatorAccess(tx, c, s);
    return caseById(tx, id, c.get("operator").organizationId, true);
  };
  const refresh = async (row: CaseRow) => {
    if (s.background) scheduleCopilot(s, row);
    else await refreshConsistency(s, row);
  };

  // No expected version: a file adds to the dossier and overwrites nothing, so the citizen
  // answering at the same moment must not refuse it. The lock still orders the two writes.
  app.post("/cases/:id/documents", async (c) => {
    const operator = c.get("operator");
    const initial = await caseOf(c);
    const { row, created } = await uploadDocument(c, s, initial, {
      actor: operator.id,
      operatorId: operator.id,
      language: "it",
      current: (db, lock) =>
        lock ? locked(db, c, initial.id) : caseById(db, initial.id, operator.organizationId),
      assertOpen,
      sees: () => true,
      stored: async (tx, current, details) => {
        const now = s.clock();
        const updated = await advanceAtDesk(tx, current, current, now, operator.id);
        await audit(tx, updated, "operator", "document.desk_uploaded", now, operator.id, details);
        return updated;
      },
    });
    return c.json(await dossier(c, row), created ? 201 : 200);
  });

  // Also for the citizen's files: one left without its item by a correction is put back here.
  app.patch("/cases/:id/documents/:docId", async (c) => {
    const input = await body(c, ReassignDocumentRequest);
    const operator = c.get("operator");
    const docId = parse(Id, c.req.param("docId"));
    const { id } = await caseOf(c);
    const row = await s.db.transaction(async (tx) => {
      const current = await locked(tx, c, id);
      assertOpen(current);
      const now = s.clock();
      const view = await citizenView(tx, current, now, "it", true);
      const document = view.documents.find((entry) => entry.id === docId);
      if (!document) throw notFound();
      const item = view.checklist.find((entry) => entry.id === input.checklistItemId);
      if (input.checklistItemId && !item)
        throw new ApiFailure("conflict", 409, "La checklist è cambiata. Ricarica il fascicolo.");
      if (document.checklistItemId === input.checklistItemId) return current;
      await clearReviews(tx, current.id, [document.checklistItemId, input.checklistItemId]);
      await tx
        .update(documents)
        .set({
          checklistItemId: input.checklistItemId,
          memberId: item?.memberId ?? null,
          rejectedAt: null,
        })
        .where(and(eq(documents.id, docId), eq(documents.caseId, current.id)));
      const updated = await advanceAtDesk(tx, current, current, now, operator.id);
      await audit(tx, updated, "operator", "document.reassigned", now, operator.id);
      return updated;
    });
    await refresh(row);
    return c.json(await dossier(c, row));
  });

  // Only what the desk added: a scan in the wrong dossier. The citizen's files are rejected.
  app.delete("/cases/:id/documents/:docId", async (c) => {
    const operator = c.get("operator");
    const docId = parse(Id, c.req.param("docId"));
    const { id } = await caseOf(c);
    const action = idempotent(
      s,
      c,
      { caseId: id, actor: operator.id, route: "documents.delete" },
      { id: docId },
    );
    const { row, replayed } = await s.db.transaction(async (tx) => {
      const current = await locked(tx, c, id);
      if (await replayOf(tx, action, s.clock())) return { row: current, replayed: true };
      assertOpen(current);
      const now = s.clock();
      const mine = and(eq(documents.id, docId), eq(documents.caseId, current.id));
      const [document] = await tx.select().from(documents).where(mine);
      if (!document) throw notFound();
      if (!document.uploadedByOperatorId)
        throw new ApiFailure(
          "conflict",
          409,
          "Questo documento lo ha inviato il cittadino: puoi rifiutarlo, non eliminarlo.",
        );
      await tx.delete(documents).where(mine);
      await tx.insert(storageDeletions).values({
        id: document.id,
        caseId: current.id,
        storageKey: document.storageKey,
        createdAt: now.toISOString(),
        nextAttemptAt: now.toISOString(),
      });
      await clearReviews(tx, current.id, [document.checklistItemId]);
      const updated = await advanceAtDesk(tx, current, current, now, operator.id);
      await audit(tx, updated, "operator", "document.deleted", now, operator.id);
      await remember(tx, action, now);
      return { row: updated, replayed: false };
    });
    if (!replayed) {
      await retryStorageDeletions(s, docId);
      await refresh(row);
    }
    return c.json(await dossier(c, row));
  });

  app.get("/cases/:id/answers", async (c) =>
    c.json(CaseInterview.parse(deskInterview(await caseOf(c)))),
  );

  app.post("/cases/:id/answers/preview", async (c) => {
    const { expectedUpdatedAt, change } = await body(c, UpdateAnswersRequest);
    const current = await caseOf(c);
    assertOpen(current);
    assertCaseVersion(current, expectedUpdatedAt);
    const stored = await s.db.select().from(documents).where(eq(documents.caseId, current.id));
    return c.json(preview(current, applyDeskChange(current, change, s.clock()), change, stored));
  });

  app.patch("/cases/:id/answers", async (c) => {
    // The version is a precondition, not what the operator asked: it stays out of the key.
    const { expectedUpdatedAt, change } = await body(c, UpdateAnswersRequest);
    const operator = c.get("operator");
    const { id } = await caseOf(c);
    const action = idempotent(
      s,
      c,
      { caseId: id, actor: operator.id, route: "desk.answers" },
      change,
    );
    const { row, changed } = await s.db.transaction(async (tx) => {
      const current = await locked(tx, c, id);
      if (await replayOf(tx, action, s.clock())) return { row: current, changed: false };
      assertOpen(current);
      assertCaseVersion(current, expectedUpdatedAt);
      const now = s.clock();
      const candidate = applyDeskChange(current, change, now);
      const changes = describeChanges(
        current,
        candidate,
        "questionId" in change ? change.questionId : undefined,
      );
      if (!changes.length && same(current.confirmedAnswers, candidate.confirmedAnswers))
        return { row: current, changed: false };
      // «Quasi pronta» said nothing was missing; the correction says otherwise. Same outcome as
      // asking the citizen for it, or the judgement would be measured as right.
      if (checklistEffect(current, candidate).added.some((item) => item.required))
        await recordIntegrationRequested(tx, current, now, operator.id);
      await detachRemovedMembers(tx, current, candidate);
      const updated = await advanceAtDesk(tx, current, candidate, now, operator.id);
      if (renewalPending(current.answers) && !renewalPending(updated.answers))
        await audit(tx, updated, "operator", "renewal.household_confirmed", now, operator.id, {
          year: current.renewalYear,
        });
      const corrected = changes.some((entry) => entry.previous !== null);
      // A first answer replaces nothing: its value is in the dossier, not in the history.
      await storeChanges(
        tx,
        updated,
        "operator",
        corrected ? "answer.corrected" : "answer.desk_added",
        corrected ? changes : [],
        now,
        operator.id,
      );
      await remember(tx, action, now);
      return { row: updated, changed: true };
    });
    if (changed) await refresh(row);
    return c.json({ case: await dossier(c, row), interview: deskInterview(row) });
  });
}

/** The decision was about other files than the ones the item holds now. */
async function clearReviews(tx: Database, caseId: string, itemIds: (string | null)[]) {
  for (const itemId of new Set(itemIds))
    if (itemId)
      await tx
        .delete(checklistReviews)
        .where(and(eq(checklistReviews.caseId, caseId), eq(checklistReviews.itemId, itemId)));
}
