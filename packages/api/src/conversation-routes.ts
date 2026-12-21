import { recordOverwrites } from "./desk";
import { readableAnswer, renewalPending } from "@avanti/core";
import { appendConversationTurns, turnStillLatest } from "./conversation-messages";
import { eq } from "drizzle-orm";
import { cases, settings } from "@avanti/db";
import {
  ConversationRequest,
  ConversationConfirmRequest,
  IntakeTurn,
  MemberInput,
  type ConversationState,
  type Language,
} from "@avanti/contracts";
import { deterministicReply, converseTask, outputViolations, type ConverseInput } from "@avanti/ai";
import { applyValidatedAnswer, assertProposalCurrent, toldHousehold } from "./citizen-turn";
import { citizenView, audit, type CaseRow } from "./dossier";
import {
  openQuestions,
  askNext,
  validateProposals,
  mergeProposals,
  pendingProposals,
  confirmedContext,
  inCatalogOrder,
} from "./conversation-state";
import { currentCitizenLink } from "./citizen-link";
import { idempotent, remember, replayOf } from "./idempotency";
import { nextCaseUpdate } from "./case-version";
import { detachRemovedMembers } from "./household-cleanup";
import { observeAi } from "./operational-telemetry";
import { ApiFailure, notFound } from "./security";
import { body, mutableCitizen, type App, type Services } from "./context";
import { intakeEmergency, intakeViolence, t } from "@avanti/core";

const invalidText: Record<Language, (max: string) => string> = {
  it: (max) => `Scrivi un messaggio da 1 a ${max} caratteri.`,
  en: (max) => `Write a message of 1 to ${max} characters.`,
  fr: (max) => `Écrivez un message de 1 à ${max} caractères.`,
  es: (max) => `Escribe un mensaje de 1 a ${max} caracteres.`,
  ro: (max) => `Scrie un mesaj de la 1 la ${max} de caractere.`,
  uk: (max) => `Напишіть повідомлення від 1 до ${max} символів.`,
  ar: (max) => `اكتب رسالة من 1 إلى ${max} حرف.`,
  bn: (max) => `১ থেকে ${max} অক্ষরের একটি বার্তা লিখুন।`,
};

/** The refusal of a text that is empty or longer than `max`, in the citizen's language. */
export function invalidTextMessage(language: Language, max: number) {
  const digits = new Intl.NumberFormat(language === "bn" ? "bn" : "en", { useGrouping: false });
  return invalidText[language](digits.format(max));
}

/** The longest free text of an intake turn, read from the contract so field and server agree. */
export const TURN_TEXT_MAX = (() => {
  const text = IntakeTurn.options.find((option) => option.shape.type.value === "text");
  const max = text && "text" in text.shape ? text.shape.text.maxLength : null;
  if (!max) throw new Error("IntakeTurn text has no maximum length");
  return max;
})();
const CONVERSATION_TEXT_MAX = ConversationRequest.shape.text.maxLength ?? 1000;

export async function readConversationText(c: Parameters<typeof body>[0], row: CaseRow) {
  const raw: unknown = await c.req.json().catch(() => null);
  const parsed = ConversationRequest.safeParse(raw);
  if (!parsed.success)
    throw new ApiFailure(
      "bad_request",
      400,
      invalidTextMessage(row.language, CONVERSATION_TEXT_MAX),
      { text: "Valore non valido." },
    );
  return parsed.data;
}

/** A text turn (the story, a written answer): the contract's limit, refused in the citizen's language. */
export function assertTurnText(raw: unknown, row: CaseRow) {
  const parsed = IntakeTurn.safeParse(raw);
  if (!parsed.success)
    throw new ApiFailure("bad_request", 400, invalidTextMessage(row.language, TURN_TEXT_MAX), {
      text: "Valore non valido.",
    });
}
async function state(s: Services, row: CaseRow): Promise<ConversationState> {
  return (await citizenView(s.db, row, s.clock())).conversation!;
}
export function mountConversationRoutes(app: App, s: Services) {
  app.get("/c/:token/conversation", async (c) => c.json(await state(s, c.get("citizen"))));
  app.post("/c/:token/conversation", async (c) => {
    const initial = c.get("citizen");
    const { text } = await readConversationText(c, initial);
    const action = idempotent(
      s,
      c,
      { caseId: initial.id, actor: "citizen", route: "conversation" },
      { text },
    );
    // A retry of a delivered message shows the conversation instead of repeating the turn. The
    // same words after the citizen said something else are a new message («sì» to another question).
    const retry = (db: typeof s.db) =>
      replayOf(db, action, s.clock(), {
        holds: (result) => turnStillLatest(db, initial.id, result.turnId),
      });
    if (await retry(s.db))
      return c.json(await state(s, await currentCitizenLink(s.db, initial, s.clock())));
    mutableCitizen(initial);
    if (!initial.practiceId) throw new ApiFailure("bad_request", 400, "Scegli prima la pratica.");
    if (intakeEmergency(text)) {
      const updated = await s.db.transaction(async (tx) => {
        const current = await currentCitizenLink(tx, initial, s.clock(), true);
        if (await retry(tx)) return current;
        mutableCitizen(current);
        const now = s.clock();
        const [updated] = await tx
          .update(cases)
          .set({
            conversationProposals: [],
            conversationEngine: "heuristic",
            updatedAt: nextCaseUpdate(current, now),
          })
          .where(eq(cases.id, current.id))
          .returning();
        if (!updated) throw notFound();
        const [turnId] = await appendConversationTurns(tx, current.id, now, [
          {
            role: "assistant",
            text: [
              t(current.language, "intakeEmergency"),
              intakeViolence(text) ? t(current.language, "intakeViolence") : "",
            ]
              .filter(Boolean)
              .join(" "),
            kind: "message",
            questionId: null,
          },
        ]);
        await audit(tx, updated, "citizen", "citizen.safety_notice", now);
        await remember(tx, action, now, { turnId: turnId ?? null });
        return updated;
      });
      return c.json(await state(s, updated));
    }
    const view = await citizenView(s.db, initial, s.clock());
    const input: ConverseInput = {
      text,
      language: initial.language,
      practiceId: initial.practiceId,
      organizationName: view.organization.name,
      practiceName: view.practice!.name,
      openQuestions: openQuestions(initial),
      askNext: askNext(openQuestions(initial)),
      answered: confirmedContext(initial),
      turns: view.conversation!.turns.slice(-8),
      proposalsPending: pendingProposals(initial, s.clock()).length > 0,
    };
    const [policy] = await s.db
      .select({ enabled: settings.aiCitizenAssistant })
      .from(settings)
      .where(eq(settings.organizationId, initial.organizationId));
    const result =
      s.ai.converse && policy?.enabled !== false
        ? await observeAi(s, initial, () => s.ai.converse!(input))
        : { ...converseTask.heuristic(input), engine: "heuristic" as const };
    const row = await s.db.transaction(async (tx) => {
      const current = await currentCitizenLink(tx, initial, s.clock(), true);
      // A concurrent attempt with the same key committed while this one waited for the AI.
      if (await retry(tx)) return current;
      mutableCitizen(current);
      assertProposalCurrent(initial, current);
      const citizenTexts = [
        ...input.turns.filter((t) => t.role === "citizen").map((t) => t.text),
        text,
      ];
      const proposals = validateProposals(current, result.proposals, citizenTexts, s.clock());
      const pending = mergeProposals(pendingProposals(current, s.clock()), proposals);
      // The model's reply goes with its proposals: with all of them dropped it would point to a
      // card that is not there, or to values that were refused.
      const modelReply =
        result.reply &&
        !(result.proposals.length > 0 && proposals.length === 0) &&
        !outputViolations(result.reply, citizenTexts.join("\n"), current.language).length
          ? result.reply
          : null;
      const reply = modelReply ?? deterministicReply(input, pending.length > 0);
      // Only a reply that asks the question is tagged with it: the card under it then shows the
      // official prompt in one small line instead of a second title (never hidden, since the
      // model's wording may differ). Off-topic, operator, safety and manipulation replies may
      // not restate it, and with proposals waiting the question comes after the card.
      const asks =
        !pending.length &&
        (!modelReply ||
          result.engine === "heuristic" ||
          result.intent === "answer" ||
          result.intent === "question");
      const [updated] = await tx
        .update(cases)
        .set({
          conversationProposals: pending,
          conversationEngine: result.engine,
          citizenRequestId: null,
          updatedAt: nextCaseUpdate(current, s.clock()),
        })
        .where(eq(cases.id, current.id))
        .returning();
      if (!updated) throw notFound();
      const now = s.clock();
      const [turnId] = await appendConversationTurns(tx, current.id, now, [
        { role: "citizen", text, kind: "message", questionId: null },
        asks
          ? {
              role: "assistant",
              text: reply,
              kind: input.askNext.length ? "question" : "summary",
              questionId: input.askNext[0]?.id ?? null,
            }
          : { role: "assistant", text: reply, kind: "message", questionId: null },
      ]);
      await audit(tx, updated, "citizen", "conversation.updated", now, null, {
        proposalsCount: proposals.length,
        heuristic: result.engine === "heuristic",
      });
      await remember(tx, action, now, { turnId: turnId ?? null });
      return updated;
    });
    return c.json(await state(s, row));
  });
  app.post("/c/:token/conversation/confirm", async (c) => {
    const input = await body(c, ConversationConfirmRequest);
    const action = idempotent(
      s,
      c,
      { caseId: c.get("citizen").id, actor: "citizen", route: "conversation.confirm" },
      input,
    );
    const row = await s.db.transaction(async (tx) => {
      const current = await currentCitizenLink(tx, c.get("citizen"), s.clock(), true);
      if (await replayOf(tx, action, s.clock())) return current;
      mutableCitizen(current);
      const pending = pendingProposals(current, s.clock());
      const ids = [...input.accept.map((p) => p.proposalId), ...input.reject];
      if (ids.some((id) => !pending.some((p) => p.id === id)))
        throw new ApiFailure(
          "conflict",
          409,
          "Le proposte sono cambiate. Rileggi la conversazione.",
        );
      const confirmed = new Set(current.confirmedAnswers);
      const accepted = pending.filter((p) => input.accept.some((a) => a.proposalId === p.id));
      const confirmations: { questionId: string; text: string }[] = [];
      // Catalog order makes validation independent of the order of cards in the request; a line
      // whose question closed with a dropped one (a bank without its accounts) is left out.
      const answers = inCatalogOrder(current, accepted, current.language, (proposal, q, before) => {
        const value =
          input.accept.find((a) => a.proposalId === proposal.id)!.value ?? proposal.value;
        let next = applyValidatedAnswer(
          current.practiceId!,
          before,
          proposal.questionId,
          value,
          current.language,
          s.clock(),
        );
        if (proposal.questionId === "household_count" && !Array.isArray(next.members))
          next = {
            ...next,
            ...toldHousehold(proposal.evidence, current, next.household_count),
          };
        confirmed.add(proposal.questionId);
        confirmations.push({
          questionId: q.id,
          text: readableAnswer(next[q.id]!, q, current.language),
        });
        return next;
      });
      const remaining = pending.filter((p) => !ids.includes(p.id));
      const members = MemberInput.array().safeParse(answers.members);
      const editingQuestion =
        members.success &&
        typeof answers.household_count === "number" &&
        members.data.length !== answers.household_count
          ? "members"
          : accepted.some((p) => p.questionId === current.editingQuestion)
            ? null
            : current.editingQuestion;
      const candidate = { ...current, answers, conversationProposals: remaining, editingQuestion };
      const [updated] = await tx
        .update(cases)
        .set({
          answers,
          ...(current.renewalYear && renewalPending(current.answers) && !renewalPending(answers)
            ? { renewalHouseholdConfirmedAt: s.clock().toISOString() }
            : {}),
          confirmedAnswers: [...confirmed].filter((id) => Object.hasOwn(answers, id)),
          conversationProposals: pendingProposals(candidate, s.clock()),
          editingQuestion: candidate.editingQuestion,
          citizenRequestId: null,
          updatedAt: nextCaseUpdate(current, s.clock()),
        })
        .where(eq(cases.id, current.id))
        .returning();
      if (!updated) throw notFound();
      await detachRemovedMembers(tx, current, updated);
      await recordOverwrites(tx, current, updated, s.clock());
      if (
        current.renewalYear &&
        renewalPending(current.answers) &&
        !renewalPending(updated.answers)
      )
        await audit(tx, updated, "citizen", "renewal.household_confirmed", s.clock(), null, {
          year: current.renewalYear,
        });
      for (const confirmation of confirmations) {
        await appendConversationTurns(tx, current.id, s.clock(), [
          { role: "citizen", ...confirmation, kind: "confirmation" },
        ]);
        await audit(tx, updated, "citizen", "answer.updated", s.clock(), null, {
          answersCount: Object.keys(answers).length,
        });
      }
      const ask = askNext(openQuestions(updated));
      // Cards left unanswered come first, as after a message.
      const waiting = pendingProposals(updated, s.clock()).length > 0;
      await appendConversationTurns(tx, current.id, s.clock(), [
        waiting
          ? {
              role: "assistant",
              text: deterministicReply({ askNext: ask, language: current.language }, true),
              kind: "message",
              questionId: null,
            }
          : {
              role: "assistant",
              text: deterministicReply({ askNext: ask, language: current.language }),
              kind: ask.length ? "question" : "summary",
              questionId: ask[0]?.id ?? null,
            },
      ]);
      await remember(tx, action, s.clock());
      return updated;
    });
    return c.json(await state(s, row));
  });
}
