import { enqueueUsageAlerts, logUsageAlerts } from "./commercial-usage";
import { lockRenewalConsent, setRenewalConsent } from "./renewal-consent";
import { turnAcknowledgement } from "./turn-acknowledgement";
import { appendConversationTurns, reaskInLanguage, turnStillLatest } from "./conversation-messages";
import { assertTurnText } from "./conversation-routes";
import { validateProposals, mergeProposals, pendingProposals } from "./conversation-state";
import { intakeEmergency, localIntakeIntent, readableAnswer } from "@avanti/core";
import { scheduleCopilot, refreshConsistency } from "./copilot";
import { and, asc, eq, gt, like } from "drizzle-orm";
import { observeAi } from "./operational-telemetry";
import {
  cases,
  offices,
  settings,
  documents,
  storageDeletions,
  messages,
  checklistReviews,
  nextReference,
  type Database,
} from "@avanti/db";
import {
  StartIntakeRequest,
  IntakeTurn,
  IntakeTurnResponse,
  UpdateLanguageRequest,
  UploadDocumentFields,
  ReassignDocumentRequest,
  SubmitCaseRequest,
  UPLOAD_LIMITS,
  type ChecklistItem,
  MemberInput,
  type PracticeId,
} from "@avanti/contracts";
import {
  renewalPending,
  renewalConsentEvidence,
  calendarYear,
  getQuestions,
  t,
} from "@avanti/core";
import { applyTurn, assertProposalCurrent, assertStartable, assistantReply } from "./citizen-turn";
import { detachRemovedMembers } from "./household-cleanup";
import { AiIntelligence, heuristicAnalysis } from "./ai";
import { analyzePendingDocument, scheduleDocumentRecovery } from "./document-analysis";
import { assertImageSafe } from "./image-safety";
import { pdfPages, PdfTooManyPages } from "./pdf-pages";
import { retryStorageDeletions } from "./storage-cleanup";
import { safeError } from "./logging";
import {
  newToken,
  hashToken,
  hashBytes,
  ApiFailure,
  notFound,
  sanitizeName,
  sniffMime,
} from "./security";
import { citizenView, audit, type CaseRow } from "./dossier";
import { automaticAssistanceNotice } from "./disclosure";
import { currentCitizenLink, lockCase } from "./citizen-link";
import {
  body,
  citizenEditable,
  parse,
  mutableCitizen,
  type App,
  type Services,
  type ApiContext,
} from "./context";

import { visibleToCitizen } from "./document-visibility";
import { nextCaseUpdate } from "./case-version";
import { idempotent, remember, replayOf, type IdempotentResult } from "./idempotency";
import { enqueueSubmissionReceipt, scheduleNotificationDelivery } from "./notifications";

export { assertStartable } from "./citizen-turn";
const localCitizenIntelligence = new AiIntelligence();

export async function createCase(
  db: Database,
  office: typeof offices.$inferSelect,
  input: {
    language: CaseRow["language"];
    practiceId?: PracticeId;
    practiceYear?: number;
    contact?: CaseRow["contact"];
  },
  now: Date,
  actor: "citizen" | "operator" = "citizen",
  actorId: string | null = null,
) {
  assertStartable(input.practiceId);
  const token = newToken();
  const [config] = await db
    .select()
    .from(settings)
    .where(eq(settings.organizationId, office.organizationId));
  const [row] = await db
    .insert(cases)
    .values({
      id: crypto.randomUUID(),
      organizationId: office.organizationId,
      officeId: office.id,
      tokenHash: hashToken(token),
      reference: await nextReference(db, office.organizationId, calendarYear(now)),
      language: input.language,
      practiceId: input.practiceId ?? null,
      status: "intake",
      answers: input.practiceYear === undefined ? {} : { practice_year: input.practiceYear },
      contact: input.contact ?? null,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + (config?.linkDays ?? 60) * 86400000).toISOString(),
    })
    .returning();
  if (!row) throw new Error("Case insert failed");
  await db.insert(messages).values({
    id: crypto.randomUUID(),
    caseId: row.id,
    role: "system",
    text: automaticAssistanceNotice[row.language],
    originalText: automaticAssistanceNotice.it,
    createdAt: now.toISOString(),
  });
  await audit(db, row, actor, "case.created", now, actorId);
  return { token, row };
}
async function touchCase(db: Database, row: CaseRow, now: Date) {
  const [updated] = await db
    .update(cases)
    .set({ updatedAt: nextCaseUpdate(row, now), citizenRequestId: null })
    .where(eq(cases.id, row.id))
    .returning();
  if (!updated) throw notFound();
  return updated;
}
async function download(c: ApiContext, s: Services, row: CaseRow, id: string) {
  const [document] = await s.db
    .select()
    .from(documents)
    .where(and(eq(documents.id, id), eq(documents.caseId, row.id)))
    .limit(1);
  if (!document || (!c.get("operator") && !visibleToCitizen(document, row))) throw notFound();
  const bytes = await s.storage.get(document.storageKey);
  if (!c.get("operator")) {
    const fresh = await currentCitizenLink(s.db, row, s.clock());
    if (!visibleToCitizen(document, fresh)) throw notFound();
  }
  const disposition = "attachment";
  const name = sanitizeName(document.fileName, document.mimeType);
  const encodedName = encodeURIComponent(name).replace(
    /['()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  c.header("Content-Type", document.mimeType);
  c.header(
    "Content-Disposition",
    `${disposition}; filename="${sanitizeName("documento", document.mimeType)}"; filename*=UTF-8''${encodedName}`,
  );
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Content-Security-Policy", "default-src 'none'; sandbox; frame-ancestors 'none'");
  const operator = c.get("operator");
  await audit(
    s.db,
    row,
    operator ? "operator" : "citizen",
    "document.downloaded",
    s.clock(),
    operator?.id ?? null,
  );
  return c.body(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    }),
  );
}
export { download };

function uploadChecklistItem(
  checklist: ChecklistItem[],
  requestedId: string | undefined,
  detectedRequirementId: string | null,
) {
  if (requestedId) {
    const item = checklist.find((entry) => entry.id === requestedId);
    if (!item) {
      throw new ApiFailure("conflict", 409, "La checklist è cambiata. Riprova il caricamento.");
    }
    return item;
  }
  const candidates = checklist.filter((item) => item.requirementId === detectedRequirementId);
  return candidates.length === 1 ? candidates[0] : undefined;
}

/** What the citizen wrote in the conversation, oldest first, within the length of one story. */
async function toldStory(db: Database, caseId: string): Promise<string> {
  const rows = await db
    .select({ text: messages.text })
    .from(messages)
    .where(
      and(eq(messages.caseId, caseId), eq(messages.role, "citizen"), eq(messages.kind, "message")),
    )
    .orderBy(asc(messages.createdAt))
    .limit(20);
  let story = "";
  for (const { text } of rows) {
    const next = story ? `${story}\n${text}` : text;
    if (next.length > STORY_MAX) break;
    story = next;
  }
  return story;
}
const STORY_MAX = 2000;

export function mountCitizenRoutes(app: App, s: Services) {
  app.post("/intake", async (c) => {
    const input = await body(c, StartIntakeRequest);
    const [office] = await s.db
      .select()
      .from(offices)
      .where(eq(offices.slug, input.officeSlug))
      .limit(1);
    if (!office) throw notFound();
    const result = await s.db.transaction(async (tx) => {
      const created = await createCase(tx, office, input, s.clock());
      await audit(tx, created.row, "citizen", "privacy.accepted", s.clock(), null, {
        noticeVersion: 1,
      });
      return created;
    });
    return c.json(
      { token: result.token, case: await citizenView(s.db, result.row, s.clock()) },
      201,
    );
  });
  app.get("/c/:token", async (c) => {
    const row = c.get("citizen");
    const view = await citizenView(s.db, row, s.clock());
    scheduleDocumentRecovery(s, row.id);
    return c.json(view);
  });
  app.post("/c/:token/turn", async (c) => {
    const initial = c.get("citizen");
    const raw: unknown = await c.req.json().catch(() => null);
    if (raw && typeof raw === "object" && "type" in raw && raw.type === "text")
      assertTurnText(raw, initial);
    const input = await body(c, IntakeTurn);
    const action = idempotent(s, c, { caseId: initial.id, actor: "citizen", route: "turn" }, input);
    // The same words or the same tap after the citizen answered something else are a new turn.
    const retry = (db: typeof s.db) =>
      replayOf(db, action, s.clock(), {
        holds: (result) => turnStillLatest(db, initial.id, result.turnId),
      });
    const turnResponse = async (row: CaseRow, result: IdempotentResult) =>
      c.json(
        IntakeTurnResponse.parse({
          ...(await citizenView(s.db, row, s.clock())),
          unavailablePractice: result.unavailablePractice ?? null,
          ...(result.engine ? { engine: result.engine } : {}),
        }),
      );
    const previous = await retry(s.db);
    if (previous) return turnResponse(await currentCitizenLink(s.db, initial, s.clock()), previous);
    mutableCitizen(initial);
    const rereading =
      input.type === "choose_practice" && input.practiceId !== initial.practiceId
        ? await toldStory(s.db, initial.id)
        : "";
    const [aiSettings] =
      input.type === "text" || rereading
        ? await s.db
            .select({ enabled: settings.aiCitizenAssistant })
            .from(settings)
            .where(eq(settings.organizationId, initial.organizationId))
        : [];
    let proposal: import("./ai").IntakeProposal | null = null;
    if (input.type === "text") {
      const localSafety =
        intakeEmergency(input.text) || localIntakeIntent(input.text, true) === "manipulation";
      const intelligence =
        aiSettings?.enabled === false || localSafety ? localCitizenIntelligence : s.ai;
      const work = () =>
        intelligence.intake(
          input.text,
          initial.language,
          initial.practiceId,
          initial.practiceId
            ? getQuestions(initial.practiceId, initial.answers, initial.language)
            : [],
          s.clock(),
        );
      proposal =
        aiSettings?.enabled === false || localSafety
          ? await work()
          : await observeAi(s, initial, work);
    }
    // A choice after an unclear story («ISEE per l'assegno unico» before P1, or two needs in one
    // message): the story is read again for the chosen practice, so what the citizen already told
    // comes back as proposals to confirm instead of questions asked from the start.
    let reread: import("./ai").IntakeProposal | null = null;
    if (input.type === "choose_practice" && rereading) {
      const practiceId = input.practiceId;
      const intelligence = aiSettings?.enabled === false ? localCitizenIntelligence : s.ai;
      const work = () =>
        intelligence.intake(
          rereading,
          initial.language,
          practiceId,
          getQuestions(practiceId, {}, initial.language),
          s.clock(),
        );
      const result =
        aiSettings?.enabled === false ? await work() : await observeAi(s, initial, work);
      if (!result.intent || result.intent === "need") reread = result;
    }
    const result = await s.db.transaction(async (tx) => {
      const current = await currentCitizenLink(tx, initial, s.clock(), true);
      const replay = await retry(tx);
      if (replay) return { row: current, replay };
      mutableCitizen(current);
      const now = s.clock();
      let turnId: string | null = null;
      const outcome = (unavailablePractice: PracticeId | null): IdempotentResult => ({
        unavailablePractice,
        engine: proposal?.engine ?? null,
        turnId,
      });
      if (proposal) assertProposalCurrent(initial, current);
      if (input.type === "text" && proposal?.intent && proposal.intent !== "need") {
        const emergency = proposal.intent === "emergency";
        const [updated] = await tx
          .update(cases)
          .set({
            conversationProposals: [],
            conversationEngine: proposal.engine,
            updatedAt: nextCaseUpdate(current, now),
          })
          .where(eq(cases.id, current.id))
          .returning();
        if (!updated) throw notFound();
        if (emergency) await audit(tx, updated, "citizen", "citizen.safety_notice", now);
        // Keep the deterministic notice; the sensitive story is not needed in the dossier.
        [turnId = null] = await appendConversationTurns(tx, current.id, now, [
          {
            role: "assistant",
            text: assistantReply(
              await citizenView(tx, updated, now),
              proposal,
              current.answers,
              input.text,
            ),
            kind: "message",
            questionId: null,
          },
        ]);
        await remember(tx, action, now, outcome(null));
        return { row: updated, replay: outcome(null) };
      }
      const { practiceId, answers, unavailablePractice } = applyTurn(current, input, proposal, now);
      const candidate = { ...current, practiceId, answers };
      const story = proposal && input.type === "text" && !unavailablePractice ? proposal : null;
      const told = reread && current.updatedAt === initial.updatedAt ? reread : story;
      const evidence = input.type === "text" ? input.text : rereading;
      const initialProposals =
        told && evidence
          ? validateProposals(
              candidate,
              Object.entries(
                told.practiceId === "isee_universitario"
                  ? { ...told.answers, university: true }
                  : told.answers,
              ).map(([questionId, value]) => ({
                questionId,
                value,
                confidence: Math.min(told.confidence, 0.7),
                evidence,
              })),
              [evidence],
              now,
            )
          : [];
      const [updated] = await tx
        .update(cases)
        .set({
          conversationProposals: mergeProposals(
            input.type === "choose_practice" && practiceId !== current.practiceId
              ? []
              : pendingProposals(candidate, s.clock()),
            initialProposals,
          ),
          ...(proposal ? { conversationEngine: proposal.engine } : {}),
          ...(reread && initialProposals.length ? { conversationEngine: reread.engine } : {}),
          practiceId,
          citizenRequestId: null,
          answers,
          confirmedAnswers: confirmedAnswers(current, input, answers),
          ...(current.renewalYear && renewalPending(current.answers) && !renewalPending(answers)
            ? { renewalHouseholdConfirmedAt: now.toISOString() }
            : {}),
          editingQuestion: editingQuestion(input, answers),
          updatedAt: nextCaseUpdate(current, s.clock()),
        })
        .where(eq(cases.id, current.id))
        .returning();
      if (!updated) throw notFound();
      await detachRemovedMembers(tx, current, updated);
      if (
        current.renewalYear &&
        renewalPending(current.answers) &&
        !renewalPending(updated.answers)
      )
        await audit(tx, updated, "citizen", "renewal.household_confirmed", s.clock(), null, {
          year: current.renewalYear,
        });
      await audit(
        tx,
        updated,
        "citizen",
        input.type === "edit" ? "answer.edited" : "answer.updated",
        s.clock(),
        null,
        { answersCount: Object.keys(answers).length, heuristic: proposal?.engine === "heuristic" },
      );
      if (input.type === "answer" && practiceId) {
        const question = getQuestions(practiceId, current.answers, current.language).find(
          (q) => q.id === input.questionId,
        );
        if (question)
          [turnId = null] = await appendConversationTurns(tx, current.id, now, [
            {
              role: "citizen",
              kind: "confirmation",
              questionId: question.id,
              text: readableAnswer(answers[question.id]!, question, current.language),
            },
          ]);
      }
      if (input.type === "choose_practice" && initialProposals.length)
        await appendConversationTurns(tx, current.id, now, [
          {
            role: "assistant",
            text: t(current.language, "checkProposals"),
            kind: "message",
            questionId: null,
          },
        ]);
      if (input.type === "text") {
        [turnId = null] = await appendConversationTurns(tx, current.id, now, [
          { role: "citizen", text: input.text, kind: "message", questionId: null },
        ]);
        const view = await citizenView(tx, updated, now);
        await appendConversationTurns(tx, current.id, now, [
          {
            role: "assistant",
            text:
              unavailablePractice || !proposal
                ? assistantReply(
                    view,
                    proposal,
                    current.answers,
                    input.text,
                    current.practiceId,
                    unavailablePractice,
                  )
                : [
                    turnAcknowledgement(
                      {
                        ...view,
                        answers: {
                          ...view.answers,
                          ...Object.fromEntries(
                            initialProposals.map((p) => [p.questionId, p.value]),
                          ),
                        },
                      },
                      proposal,
                      current.answers,
                      input.text,
                      current.practiceId,
                    ),
                    // Pending proposals come first: asking the next question would skip them.
                    initialProposals.length
                      ? t(view.language, "checkProposals")
                      : assistantReply(view, null),
                  ]
                    .filter(Boolean)
                    .join(" "),
            kind: initialProposals.length ? "message" : view.nextQuestion ? "question" : "summary",
            questionId: initialProposals.length ? null : (view.nextQuestion?.id ?? null),
          },
        ]);
      }
      await remember(tx, action, now, outcome(unavailablePractice));
      return { row: updated, replay: outcome(unavailablePractice) };
    });
    return turnResponse(result.row, result.replay);
  });
  app.put("/c/:token/language", async (c) => {
    const input = await body(c, UpdateLanguageRequest);
    const row = await s.db.transaction(async (tx) => {
      const current = await currentCitizenLink(tx, c.get("citizen"), s.clock(), true);
      // Choosing the language already in use changes nothing: no write, no audit row.
      if (current.language === input.language) return current;
      // A sent case is still read by the citizen: receipt, documents to bring, later requests.
      // The language is a reading preference, not dossier content, so it changes without
      // advancing updated_at: the operator's open dossier keeps its version and the near-ready
      // suggestion (content_version, migration 0026) stays. Every other write keeps refusing.
      if (!citizenEditable(current)) {
        const [updated] = await tx
          .update(cases)
          .set({ language: input.language })
          .where(eq(cases.id, current.id))
          .returning();
        if (!updated) throw notFound();
        await audit(tx, updated, "citizen", "language.updated", s.clock());
        return updated;
      }
      const [updated] = await tx
        .update(cases)
        .set({
          citizenRequestId: null,
          language: input.language,
          updatedAt: nextCaseUpdate(current, s.clock()),
        })
        .where(eq(cases.id, current.id))
        .returning();
      if (!updated) throw notFound();
      await audit(tx, updated, "citizen", "language.updated", s.clock());
      await reaskInLanguage(tx, current, updated, s.clock());
      return updated;
    });
    return c.json(await citizenView(s.db, row, s.clock()));
  });
  app.post("/c/:token/documents", async (c) => {
    const initial = c.get("citizen");
    const scope = { caseId: initial.id, actor: "citizen", route: "documents.upload" };
    const keyed = (upload: Awaited<ReturnType<typeof readUpload>> | null) =>
      idempotent(
        s,
        c,
        scope,
        upload && {
          checklistItemId: upload.fields.checklistItemId ?? null,
          sha256: hashBytes(upload.bytes),
        },
      );
    // A stored upload with this key: compare the file before answering, but without reserving
    // storage, so the retry also works after the case was sent and never reaches storage again.
    if (await replayOf(s.db, keyed(null), s.clock(), { matchInput: false })) {
      if (!(await replayOf(s.db, keyed(await readUpload(c)), s.clock())))
        throw new ApiFailure("conflict", 409, "Il caricamento è cambiato. Riprova il file.");
      return c.json(
        await citizenView(s.db, await currentCitizenLink(s.db, initial, s.clock()), s.clock()),
        201,
      );
    }
    mutableCitizen(initial);
    const id = crypto.randomUUID();
    const leaseId = `upload:${id}`;
    const requestedKey = `${initial.organizationId}/${initial.id}/${id}`;
    let key = requestedKey;
    let writeStarted = false;
    let putSucceeded = false;
    let committed = false;
    // Reserve before consuming the body. Submit and other instances share the case lock.
    await s.db.transaction(async (tx) => {
      await lockCase(tx, initial, s.clock());
      await tx.insert(storageDeletions).values({
        id: leaseId,
        caseId: initial.id,
        storageKey: requestedKey,
        createdAt: s.clock().toISOString(),
        nextAttemptAt: new Date(s.clock().getTime() + 600000).toISOString(),
      });
    });
    try {
      const upload = await readUpload(c);
      const { file, fields, bytes } = upload;
      const action = keyed(upload);
      // A concurrent attempt stored it while this one read the body: no AI, no second copy.
      if (await replayOf(s.db, action, s.clock()))
        throw new ReplayedUpload(await currentCitizenLink(s.db, initial, s.clock()));
      const mime = sniffMime(bytes);
      if (!mime || !UPLOAD_LIMITS.mimeTypes.some((t) => t === mime))
        throw new ApiFailure("unsupported_file", 415, "Carica un PDF o un'immagine supportata.");
      if (file.type && file.type !== "application/octet-stream" && file.type !== mime)
        throw new ApiFailure(
          "unsupported_file",
          415,
          "Il tipo dichiarato non corrisponde al file.",
        );
      assertImageSafe(bytes, mime);
      const pages = await pdfPages(bytes, mime).catch((error: unknown) => {
        throw error instanceof PdfTooManyPages ? new PdfTooManyPages(initial.language) : error;
      });
      const view = await citizenView(s.db, initial, s.clock(), "it", true);
      assertDocumentLimit(view.documents.length);
      assertCaseBytes(view.documents, file.size);
      if (fields.checklistItemId && !view.checklist.some((i) => i.id === fields.checklistItemId))
        throw new ApiFailure("bad_request", 400, "Voce della checklist non valida.");
      // A double tap in the gallery, or a retry under a new key: no second copy, no AI call.
      if (await sameFileStored(s.db, initial, bytes, fields.checklistItemId ?? null)) {
        const current = await currentCitizenLink(s.db, initial, s.clock());
        // Stored meanwhile by an attempt with this same key: that is a retry, not a duplicate.
        if (await replayOf(s.db, action, s.clock())) throw new ReplayedUpload(current);
        throw new DuplicateUpload(current);
      }
      const fileName = sanitizeName(file.name, mime);
      const requirements = [...new Set(view.checklist.map((i) => i.requirementId))];
      const analysis = s.background
        ? heuristicAnalysis(fileName, requirements)
        : await s.ai.analyze(bytes, mime, fileName, requirements);
      writeStarted = true;
      key = await s.storage.put(requestedKey, bytes, mime);
      putSucceeded = true;
      const row = await s.db.transaction(async (tx) => {
        const current = await currentCitizenLink(tx, initial, s.clock(), true);
        if (await replayOf(tx, action, s.clock())) throw new ReplayedUpload(current);
        mutableCitizen(current);
        // The same file sent twice at once: both passed the first check before either stored it.
        if (await sameFileStored(tx, current, bytes, fields.checklistItemId ?? null))
          throw new DuplicateUpload(current);
        // Locked until commit: the cleanup claims the same row with SKIP LOCKED, so it can
        // neither delete this file mid-commit nor be overtaken by a commit after deleting it.
        const [lease] = await tx
          .select()
          .from(storageDeletions)
          .where(
            and(
              eq(storageDeletions.id, leaseId),
              gt(storageDeletions.nextAttemptAt, s.clock().toISOString()),
            ),
          )
          .for("update");
        if (!lease)
          throw new ApiFailure("conflict", 409, "Il caricamento è scaduto. Riprova il file.");
        const fresh = await citizenView(tx, current, s.clock(), "it", true);
        assertDocumentLimit(fresh.documents.length);
        assertCaseBytes(fresh.documents, file.size);
        const item = uploadChecklistItem(
          fresh.checklist,
          fields.checklistItemId,
          analysis.detectedRequirementId,
        );
        if (item)
          await tx
            .delete(checklistReviews)
            .where(
              and(eq(checklistReviews.caseId, current.id), eq(checklistReviews.itemId, item.id)),
            );
        await tx.insert(documents).values({
          id,
          caseId: current.id,
          fileName,
          mimeType: mime,
          sizeBytes: bytes.length,
          pages,
          storageKey: key,
          sha256: hashBytes(bytes),
          uploadedAt: s.clock().toISOString(),
          checklistItemId: item?.id ?? null,
          memberId: item?.memberId ?? null,
          status: s.background ? "processing" : "analyzed",
          analysis: s.background ? null : analysis,
        });
        await tx.delete(storageDeletions).where(eq(storageDeletions.id, leaseId));
        const updated = await touchCase(tx, current, s.clock());
        await audit(tx, current, "citizen", "document.uploaded", s.clock(), null, {
          bytes: bytes.length,
          heuristic: analysis.engine === "heuristic",
        });
        await remember(tx, action, s.clock());
        return updated;
      });
      committed = true;
      const response = await citizenView(s.db, row, s.clock());
      if (s.background) {
        try {
          s.background(async () => {
            try {
              await analyzePendingDocument(s, id);
            } catch {
              /* The maintenance job retries persisted processing documents. */
            }
          });
        } catch {
          /* Scheduling is optional; the durable job already exists. */
        }
      }
      if (!s.background) await refreshConsistency(s, row);
      return c.json(response, 201);
    } catch (error) {
      if (committed) throw error;
      if (!writeStarted) {
        await s.db.delete(storageDeletions).where(eq(storageDeletions.id, leaseId));
        if (error instanceof ReplayedUpload)
          return c.json(await citizenView(s.db, error.row, s.clock()), 201);
        if (error instanceof DuplicateUpload)
          return c.json(await citizenView(s.db, error.row, s.clock()), 200);
        throw error;
      }
      // A failed put can have an ambiguous remote result; retain its original cleanup deadline.
      if (!putSucceeded) throw error;
      try {
        await s.storage.delete(key);
        await s.db.delete(storageDeletions).where(eq(storageDeletions.id, leaseId));
      } catch (cleanupError) {
        await s.db
          .insert(storageDeletions)
          .values({
            id: leaseId,
            caseId: initial.id,
            storageKey: key,
            createdAt: s.clock().toISOString(),
            nextAttemptAt: s.clock().toISOString(),
          })
          .onConflictDoUpdate({
            target: storageDeletions.id,
            set: { storageKey: key, nextAttemptAt: s.clock().toISOString() },
          })
          .catch((insertError) => {
            (s.errorLogger ?? console.error)({
              requestId: c.get("requestId"),
              ...safeError(insertError),
            });
          });
        (s.storageLogger ?? console.error)({
          op: "upload.rollback",
          caseId: initial.id,
          documentId: id,
          errorName: safeError(cleanupError).name,
        });
      }
      // A concurrent attempt with the same key stored the document: this copy was removed above.
      if (error instanceof ReplayedUpload)
        return c.json(await citizenView(s.db, error.row, s.clock()), 201);
      // 200, not 201: nothing new was stored, and the page says the file was already there.
      if (error instanceof DuplicateUpload)
        return c.json(await citizenView(s.db, error.row, s.clock()), 200);
      throw error;
    }
  });
  app.patch("/c/:token/documents/:id", async (c) => {
    const input = await body(c, ReassignDocumentRequest);
    const row = await s.db.transaction(async (tx) => {
      const current = await lockCase(tx, c.get("citizen"), s.clock());
      const view = await citizenView(tx, current, s.clock());
      const item = view.checklist.find((i) => i.id === input.checklistItemId);
      if (input.checklistItemId && !item)
        throw new ApiFailure("bad_request", 400, "Voce della checklist non valida.");
      const [previous] = await tx
        .select()
        .from(documents)
        .where(and(eq(documents.id, c.req.param("id")), eq(documents.caseId, current.id)));
      if (!previous || !visibleToCitizen(previous, current)) throw notFound();
      for (const itemId of new Set([previous.checklistItemId, input.checklistItemId]))
        if (itemId)
          await tx
            .delete(checklistReviews)
            .where(
              and(eq(checklistReviews.caseId, current.id), eq(checklistReviews.itemId, itemId)),
            );
      const updated = await tx
        .update(documents)
        // Moved to another item, the file is judged again: an old rejection was about the old one.
        .set({
          checklistItemId: input.checklistItemId,
          memberId: item?.memberId ?? null,
          rejectedAt: null,
        })
        .where(and(eq(documents.id, c.req.param("id")), eq(documents.caseId, current.id)))
        .returning();
      if (!updated.length) throw notFound();
      const touched = await touchCase(tx, current, s.clock());
      await audit(tx, touched, "citizen", "document.reassigned", s.clock());
      return touched;
    });
    return c.json(await citizenView(s.db, row, s.clock()));
  });
  app.delete("/c/:token/documents/:id", async (c) => {
    const action = idempotent(
      s,
      c,
      { caseId: c.get("citizen").id, actor: "citizen", route: "documents.delete" },
      { id: c.req.param("id") },
    );
    let replayed = false;
    const row = await s.db.transaction(async (tx) => {
      const current = await currentCitizenLink(tx, c.get("citizen"), s.clock(), true);
      // Without this the retry finds no document and the page shows "not found".
      if (await replayOf(tx, action, s.clock())) {
        replayed = true;
        return current;
      }
      mutableCitizen(current);
      const [candidate] = await tx
        .select()
        .from(documents)
        .where(and(eq(documents.id, c.req.param("id")), eq(documents.caseId, current.id)));
      if (!candidate || !visibleToCitizen(candidate, current)) throw notFound();
      const [deleted] = await tx
        .delete(documents)
        .where(and(eq(documents.id, c.req.param("id")), eq(documents.caseId, current.id)))
        .returning();
      if (!deleted) throw notFound();
      await tx.insert(storageDeletions).values({
        id: deleted.id,
        caseId: current.id,
        storageKey: deleted.storageKey,
        createdAt: s.clock().toISOString(),
        nextAttemptAt: s.clock().toISOString(),
      });
      if (deleted.checklistItemId)
        await tx
          .delete(checklistReviews)
          .where(
            and(
              eq(checklistReviews.caseId, current.id),
              eq(checklistReviews.itemId, deleted.checklistItemId),
            ),
          );
      const touched = await touchCase(tx, current, s.clock());
      await audit(tx, touched, "citizen", "document.deleted", s.clock());
      await remember(tx, action, s.clock());
      return touched;
    });
    if (!replayed) await retryStorageDeletions(s, c.req.param("id"));
    return c.json(await citizenView(s.db, row, s.clock()));
  });
  app.get("/c/:token/documents/:id/file", (c) =>
    download(c, s, c.get("citizen"), c.req.param("id")),
  );
  app.post("/c/:token/submit", async (c) => {
    const input = await body(c, SubmitCaseRequest);
    const action = idempotent(
      s,
      c,
      { caseId: c.get("citizen").id, actor: "citizen", route: "submit" },
      input,
    );
    const result = await s.db.transaction(async (tx) => {
      if (input.renewalContactConsent !== undefined) await lockRenewalConsent(tx, c.get("citizen"));
      const current = await currentCitizenLink(tx, c.get("citizen"), s.clock(), true);
      // The first attempt already sent the case: answer with it, not "in revisione". Once the
      // case is back with the citizen (an integration request) that submission is over, and the
      // same contacts sent again are a new submission, not a retry to swallow.
      if (await replayOf(tx, action, s.clock(), { holds: () => !citizenEditable(current) }))
        return {
          row: current,
          notificationId: undefined,
          quota: { ids: [], alerts: [] },
          replay: true,
        };
      mutableCitizen(current);
      const [upload] = await tx
        .select({ id: storageDeletions.id })
        .from(storageDeletions)
        .where(
          and(
            eq(storageDeletions.caseId, current.id),
            like(storageDeletions.id, "upload:%"),
            gt(storageDeletions.nextAttemptAt, s.clock().toISOString()),
          ),
        )
        .limit(1);
      const [processing] = await tx
        .select({ id: documents.id })
        .from(documents)
        .where(and(eq(documents.caseId, current.id), eq(documents.status, "processing")))
        .limit(1);
      if (upload || processing)
        throw new ApiFailure(
          "conflict",
          409,
          "Attendi la fine del caricamento e dell'analisi dei documenti prima di inviare.",
        );
      const view = await citizenView(tx, current, s.clock(), current.language, true);
      if (!current.practiceId || view.nextQuestion)
        throw new ApiFailure("conflict", 409, "Completa le domande prima di inviare il fascicolo.");
      const [updated] = await tx
        .update(cases)
        .set({
          status: "submitted",
          citizenRequestId: null,
          contact: input.contact,
          citizenNote: input.note ?? null,
          submittedAt: current.submittedAt ?? s.clock().toISOString(),
          firstSubmissionComplete:
            current.firstSubmissionComplete ?? view.findings.every((f) => f.severity !== "blocker"),
          updatedAt: nextCaseUpdate(current, s.clock()),
        })
        .where(eq(cases.id, current.id))
        .returning();
      if (!updated) throw notFound();
      if (input.renewalContactConsent !== undefined) {
        await setRenewalConsent(tx, updated, input.renewalContactConsent, s.clock());
        await audit(tx, updated, "citizen", "renewal.consent_updated", s.clock(), null, {
          consented: input.renewalContactConsent,
          ...renewalConsentEvidence(updated.language),
        });
      }
      await audit(tx, updated, "citizen", "case.submitted", s.clock(), null, {
        blockers: view.findings.filter((f) => f.severity === "blocker").length,
        first: current.submittedAt === null,
      });
      const notificationId =
        current.submittedAt === null ? await enqueueSubmissionReceipt(tx, s, updated) : undefined;
      const quota =
        current.submittedAt === null
          ? await enqueueUsageAlerts(tx, s, updated.organizationId, new Date(updated.submittedAt!))
          : { ids: [], alerts: [] };
      const [finalRow] = await tx.select().from(cases).where(eq(cases.id, updated.id));
      await remember(tx, action, s.clock());
      return { row: finalRow!, notificationId, quota, replay: false };
    });
    if (result.replay) return c.json(await citizenView(s.db, result.row, s.clock()));
    logUsageAlerts(result.row.organizationId, result.quota.alerts);
    for (const id of result.quota.ids) scheduleNotificationDelivery(s, id);
    scheduleNotificationDelivery(s, result.notificationId);
    scheduleCopilot(s, result.row);
    if (!s.background) await refreshConsistency(s, result.row);
    return c.json(await citizenView(s.db, result.row, s.clock()));
  });
}

function confirmedAnswers(
  current: CaseRow,
  input: IntakeTurn,
  answers: CaseRow["answers"],
): string[] {
  const confirmed = current.confirmedAnswers.filter((id) => Object.hasOwn(answers, id));
  if ((input.type === "answer" || input.type === "skip") && !confirmed.includes(input.questionId))
    confirmed.push(input.questionId);
  if (input.type === "choose_practice" && input.practiceId !== current.practiceId) return [];
  return confirmed;
}
async function readUpload(c: ApiContext) {
  let form: FormData;
  try {
    form = await c.req.formData();
  } catch {
    throw new ApiFailure("bad_request", 400, "Caricamento non valido.");
  }
  const file = form.get("file");
  if (!(file instanceof File))
    throw new ApiFailure("bad_request", 400, "Scegli un file da caricare.");
  if (!file.size) throw new ApiFailure("unsupported_file", 415, "Il file è vuoto.");
  if (form.getAll("file").length !== 1)
    throw new ApiFailure("bad_request", 400, "Carica un solo file alla volta.");
  if (file.size > UPLOAD_LIMITS.maxBytes)
    throw new ApiFailure("file_too_large", 413, "Il file è troppo grande. Il limite è 4 MB.");
  const fields = parse(UploadDocumentFields, {
    checklistItemId: form.get("checklistItemId") ?? undefined,
  });
  return { file, fields, bytes: new Uint8Array(await file.arrayBuffer()) };
}
class ReplayedUpload extends Error {
  constructor(readonly row: CaseRow) {
    super("ReplayedUpload");
  }
}
class DuplicateUpload extends Error {
  constructor(readonly row: CaseRow) {
    super("DuplicateUpload");
  }
}
/**
 * The citizen already sent these exact bytes for this item (or, with no item chosen, for any):
 * a second copy would only double the operator's work. The same file on another item stays
 * allowed (one PDF can hold two documents) and is flagged as a duplicate in the dossier.
 */
async function sameFileStored(
  db: Database,
  row: CaseRow,
  bytes: Uint8Array,
  checklistItemId: string | null,
) {
  const stored = await db
    .select()
    .from(documents)
    .where(and(eq(documents.caseId, row.id), eq(documents.sha256, hashBytes(bytes))));
  return stored.some(
    (document) =>
      visibleToCitizen(document, row) &&
      (checklistItemId === null || document.checklistItemId === checklistItemId),
  );
}
export const MAX_CASE_BYTES = 120 * 1024 * 1024;
export const MAX_CASE_DOCUMENTS = 60;
function assertCaseBytes(stored: { sizeBytes: number }[], incoming: number) {
  if (stored.reduce((total, document) => total + document.sizeBytes, incoming) > MAX_CASE_BYTES)
    throw new ApiFailure(
      "case_full",
      409,
      "Hai raggiunto il limite di 120 MB per fascicolo. Elimina i documenti non necessari.",
    );
}
function assertDocumentLimit(count: number) {
  if (count >= MAX_CASE_DOCUMENTS)
    throw new ApiFailure(
      "case_full",
      409,
      "Hai raggiunto il limite di 60 documenti. Elimina quelli non necessari.",
    );
}

function editingQuestion(input: IntakeTurn, answers: CaseRow["answers"]): string | null {
  if (input.type === "edit") return input.questionId;
  const members = MemberInput.array().safeParse(answers.members);
  if (
    members.success &&
    typeof answers.household_count === "number" &&
    members.data.length !== answers.household_count
  )
    return "members";
  return null;
}
