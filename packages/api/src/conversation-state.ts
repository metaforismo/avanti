import type { AnswerValue, ConversationState, Language, Question } from "@avanti/contracts";
import { MemberInput, Proposal } from "@avanti/contracts";
import {
  renewalPending,
  applyAnswer,
  DomainValidationError,
  getQuestions,
  readableAnswer,
} from "@avanti/core";
import type { ConverseOutput } from "@avanti/ai";
import type { CaseRow } from "./dossier";
import type { messages } from "@avanti/db";

type InterviewRow = Pick<CaseRow, "practiceId" | "answers" | "editingQuestion" | "language">;
export function openQuestions(row: InterviewRow, language: Language = row.language) {
  return row.practiceId
    ? getQuestions(row.practiceId, row.answers, language).filter(
        (q) =>
          renewalPending(row.answers) ||
          !Object.hasOwn(row.answers, q.id) ||
          q.id === row.editingQuestion,
      )
    : [];
}
export function askNext(questions: Question[]): Question[] {
  const first = questions[0],
    second = questions[1];
  if (!first) return [];
  const short = (q: Question) => q.kind === "yes_no" && q.prompt.length < 150;
  return second && first.section === second.section && short(first) && short(second)
    ? [first, second]
    : [first];
}
export const normalizeEvidence = (text: string) =>
  text.normalize("NFKC").toLocaleLowerCase().replace(/\s+/gu, " ").trim();

function mentions(text: string, name: string) {
  const escaped = normalizeEvidence(name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "u").test(
    normalizeEvidence(text),
  );
}

/**
 * Facts told together open each other's questions: the number of accounts opens each account's
 * bank. They are taken in catalog order, each against the answers projected before it, so a bank
 * named in the story is proposed with the count instead of asked later. `step` returns the
 * projected answers, or null to drop the item; items whose question never opens are dropped.
 */
export function inCatalogOrder<T extends { questionId: string }>(
  row: InterviewRow,
  items: T[],
  language: Language,
  step: (
    item: T,
    question: Question,
    answers: Record<string, AnswerValue>,
  ) => Record<string, AnswerValue> | null,
): Record<string, AnswerValue> {
  let answers = row.answers;
  const left = [...items];
  for (;;) {
    const open = openQuestions({ ...row, answers }, language);
    let best = -1;
    let position = Infinity;
    left.forEach((item, index) => {
      const at = open.findIndex((q) => q.id === item.questionId);
      if (at >= 0 && at < position) [best, position] = [index, at];
    });
    if (best < 0) return answers;
    const [item] = left.splice(best, 1);
    answers = step(item!, open[position]!, answers) ?? answers;
  }
}

export function validateProposals(
  row: InterviewRow,
  candidates: ConverseOutput["proposals"],
  citizenTexts: string[],
  now: Date,
): Proposal[] {
  if (!row.practiceId) return [];
  const seen = new Set<string>();
  const proposals: Proposal[] = [];
  const unique = candidates.filter((candidate) => {
    if (seen.has(candidate.questionId)) return false;
    seen.add(candidate.questionId);
    return true;
  });
  inCatalogOrder(row, unique, row.language, (candidate, question, projected) => {
    try {
      // Validate against the current domain graph, never against a model-created schema.
      const known = MemberInput.array().safeParse(row.answers.members);
      const knownMembers = known.success ? known.data : [];
      const proposedMembers =
        question.kind === "members" ? MemberInput.array().safeParse(candidate.value) : null;
      const proposed = proposedMembers?.success
        ? proposedMembers.data.map((member) => {
            const { id, ...person } = member;
            return id && knownMembers.some((m) => m.id === id) ? member : person;
          })
        : candidate.value;
      const next = applyAnswer(
        row.practiceId!,
        projected,
        question.id,
        proposed,
        row.language,
        now,
      );
      const value = next[question.id]!;
      if (question.kind === "members") {
        const members = MemberInput.array().parse(value);
        // Names/years must occur in citizen messages, not merely in the model's evidence.
        if (
          members.some((m) => {
            const existing = knownMembers.find(
              (k) => k.role === m.role && k.firstName === m.firstName && k.lastName === m.lastName,
            );
            return (
              (!existing && !citizenTexts.some((text) => mentions(text, m.firstName))) ||
              (m.lastName &&
                !existing &&
                !citizenTexts.some((text) => mentions(text, m.lastName!))) ||
              (m.birthYear &&
                existing?.birthYear !== m.birthYear &&
                !citizenTexts.some((text) => mentions(text, String(m.birthYear))))
            );
          })
        )
          return null;
      }
      const evidence = normalizeEvidence(candidate.evidence);
      const supported =
        evidence.length > 0 &&
        citizenTexts.some((text) => normalizeEvidence(text).includes(evidence));
      proposals.push({
        id: crypto.randomUUID(),
        questionId: question.id,
        questionText: question.prompt,
        value,
        display: readableAnswer(value, question, row.language),
        evidence: shortEvidence(candidate.evidence),
        confidence: supported ? candidate.confidence : Math.min(candidate.confidence, 0.3),
      });
      return next;
    } catch (error) {
      if (error instanceof DomainValidationError) return null;
      throw error;
    }
  });
  return proposals;
}
export function pendingProposals(
  row: CaseRow,
  now: Date,
  language: Language = row.language,
): Proposal[] {
  if (!row.practiceId) return [];
  const practiceId = row.practiceId;
  const pending = new Map<string, Proposal>();
  inCatalogOrder(row, row.conversationProposals, language, (p, q, answers) => {
    try {
      const next = applyAnswer(practiceId, answers, q.id, p.value, language, now);
      pending.set(p.id, {
        ...p,
        questionText: q.prompt,
        display: readableAnswer(p.value, q, language),
      });
      return next;
    } catch (error) {
      if (error instanceof DomainValidationError) return null;
      throw error;
    }
  });
  // Stored order: the card keeps its lines where the citizen saw them.
  return row.conversationProposals.flatMap((p) => pending.get(p.id) ?? []);
}
export function conversationState(
  row: CaseRow,
  chat: (typeof messages.$inferSelect)[],
  progress: ConversationState["progress"],
  now: Date,
  language: Language = row.language,
): ConversationState {
  const open = openQuestions(row, language);
  return {
    turns: chat.flatMap((m) =>
      (m.role === "citizen" || m.role === "assistant") &&
      m.kind !== "citizen_assistant" &&
      m.kind !== "citizen_question"
        ? [
            {
              id: m.id,
              role: m.role,
              text: m.text,
              kind: m.kind,
              questionId: m.questionId,
              createdAt: new Date(m.createdAt).toISOString(),
            },
          ]
        : [],
    ),
    proposals: pendingProposals(row, now, language),
    ask: row.conversationEngine === "heuristic" ? askNext(open).slice(0, 1) : askNext(open),
    progress,
    complete: Boolean(row.practiceId) && open.length === 0,
    engine: row.conversationEngine,
  };
}
export function mergeProposals(previous: Proposal[], next: Proposal[]) {
  return [...previous.filter((p) => !next.some((n) => n.questionId === p.questionId)), ...next];
}
export function confirmedContext(row: CaseRow): Record<string, AnswerValue> {
  return Object.fromEntries(
    Object.entries(row.answers).filter(([id]) => row.confirmedAnswers.includes(id)),
  );
}

const EVIDENCE_MAX = Proposal.shape.evidence.maxLength ?? 1000;

/**
 * A story may be longer than the quote a proposal keeps (2000 against 1000 characters): the
 * quote is its beginning, never half of a character that would make the reply invalid.
 */
function shortEvidence(text: string) {
  if (text.length <= EVIDENCE_MAX) return text;
  const cut = text.slice(0, EVIDENCE_MAX);
  return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut;
}
