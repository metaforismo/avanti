"use client";

import { ArrowRight, Check, Minus, Pencil, Plus, Trash2, UserPlus } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import type {
  AnswersPreview,
  AnswerValue,
  CaseDossier,
  CaseInterview,
  CitizenContact,
  DeskChange,
  MemberInput,
  PracticeId,
  PracticeSummary,
  Question,
  UpdateAnswersResponse,
} from "@avanti/contracts";
import { plural } from "@avanti/core/plural";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { SectionHeader } from "@/components/ui/page-header";
import { Spinner } from "@/components/ui/spinner";
import { apiFetch, ApiRequestError } from "@/lib/api";
import {
  emptyDraft,
  MAX_MEMBERS,
  memberDrafts,
  membersFrom,
  type Applicant,
  type MemberDraft,
  type MemberProblem,
} from "@/lib/console/desk";
import { fullName, withMember } from "@/lib/console/labels";
import { useResource } from "@/lib/console/use-resource";
import { createRetryKeys, withRetryKey } from "@/lib/idempotency";
import { cn } from "@/lib/cn";
import type { DossierActions } from "./dossier-view";

/** What the row being corrected is about: a question, or the person's name and contacts. */
const CONTACT = "contact";
const PRACTICE = "practice";
/** «Nessuno» in a choice of people: it excludes everyone else (core: NOBODY). */
const NOBODY = "none";

/**
 * The interview from the operator's side. Read-only until a value is corrected, and then with
 * its effect on the checklist in view before it is saved; what nobody has answered yet is asked
 * here, one tap each. In a case the citizen is still compiling it opens only on request
 * (`atDesk`): two people filling the same form is the exception, not the default.
 */
export function AnswersSection({
  dossier,
  actions,
  atDesk,
}: {
  dossier: CaseDossier;
  actions: DossierActions;
  atDesk: boolean;
}) {
  const editable = dossier.status !== "closed" && (dossier.status !== "intake" || atDesk);
  if (editable) return <DeskAnswers dossier={dossier} actions={actions} atDesk={atDesk} />;
  if (dossier.answers.length === 0) return null;
  return (
    <section aria-labelledby="answers-title">
      <SectionHeader id="answers-title" title="Risposte" />
      <Groups
        rows={dossier.answers.map((answer) => ({
          id: answer.questionId,
          section: answer.section,
          node: <Line question={answer.question}>{answer.answer}</Line>,
        }))}
      />
    </section>
  );
}

function Groups({ rows }: { rows: { id: string; section: string; node: ReactNode }[] }) {
  const sections = new Map<string, typeof rows>();
  for (const row of rows) sections.set(row.section, [...(sections.get(row.section) ?? []), row]);
  return (
    <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-5">
      {[...sections.entries()].map(([section, list]) => (
        <div key={section}>
          <h3 className="mb-2 text-sm font-semibold text-ink-2">{section}</h3>
          <ul className="divide-y divide-line overflow-hidden rounded-md border border-line bg-surface">
            {list.map((row) => (
              <li key={row.id}>{row.node}</li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function Line({
  question,
  children,
  action,
}: {
  question: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex items-start gap-3 px-4 py-2.5">
      <div className="grid min-w-0 flex-1 gap-x-4 gap-y-0.5 py-1 sm:grid-cols-2">
        <p className="text-ink-2">{question}</p>
        <p dir="auto" className="font-semibold">
          {children}
        </p>
      </div>
      {action}
    </div>
  );
}

function DeskAnswers({
  dossier,
  actions,
  atDesk,
}: {
  dossier: CaseDossier;
  actions: DossierActions;
  atDesk: boolean;
}) {
  const base = `/api/cases/${encodeURIComponent(dossier.id)}`;
  const interview = useResource<CaseInterview>(`${base}/answers`);
  const { reload, setData } = interview;
  const version = interview.data?.updatedAt;
  // Something else moved the case (the citizen, a colleague, an analysis): read it again.
  useEffect(() => {
    if (version && version < dossier.updatedAt) reload();
  }, [version, dossier.updatedAt, reload]);

  const [editing, setEditing] = useState<string | null>(null);
  const [keys] = useState(createRetryKeys);
  const section = useRef<HTMLElement>(null);
  // Where the keyboard goes once the list is back from the server: the question after the one
  // just answered, so an interview is typed without touching the mouse.
  // At the desk the first one is ready as soon as the interview is on screen.
  const arrive = useRef<{ after: string } | { on: string } | null>(atDesk ? { after: "" } : null);

  const save = async (id: string, change: DeskChange, expectedUpdatedAt?: string) => {
    const wasOpen = editing !== id;
    arrive.current = wasOpen ? { after: id } : { on: id };
    const done = await actions.desk(async (seen) => {
      const result = await withRetryKey(keys, "answers", change, (headers) =>
        apiFetch<UpdateAnswersResponse>(`${base}/answers`, {
          method: "PATCH",
          headers,
          body: { expectedUpdatedAt: expectedUpdatedAt ?? seen.updatedAt, change },
        }),
      );
      setData(result.interview);
      return result.case;
    }, `answer:${id}`);
    if (!done) arrive.current = null;
    else if (!wasOpen) setEditing(null);
    return done !== null;
  };

  const questions = interview.data?.questions;
  const answers = useMemo(
    () => new Map(dossier.answers.map((answer) => [answer.questionId, answer])),
    [dossier.answers],
  );
  // While the interview loads, the answers the dossier already carries hold the place.
  // Nobody counts the household and then lists it: with the people still to write, the list is
  // the only question, and the count follows from it.
  const known = useMemo(() => {
    const all: Entries = questions ?? [];
    const peopleOpen = all.some(
      (entry) => entry.question.kind === "members" && entry.value === null,
    );
    return all.filter(
      (entry) => !(peopleOpen && entry.question.id === "household_count" && entry.value === null),
    );
  }, [questions]);
  const open = known.filter((entry) => entry.value === null);

  useEffect(() => {
    const target = arrive.current;
    if (!target || !questions || editing) return;
    arrive.current = null;
    const list = section.current;
    if (!list) return;
    if ("on" in target) {
      list
        .querySelector<HTMLElement>(`[data-correct="${CSS.escape(target.on)}"]`)
        ?.focus({ preventScroll: true });
      return;
    }
    const from = known.findIndex((entry) => entry.question.id === target.after);
    const next =
      known.slice(from + 1).find((entry) => entry.value === null) ??
      known.find((entry) => entry.value === null);
    const place = next
      ? list.querySelector(`[data-ask="${CSS.escape(next.question.id)}"]`)
      : list.querySelector(`[data-ask="${PRACTICE}"], [data-finish]`);
    const control = place?.querySelector<HTMLElement>("button, input, select");
    control?.focus({ preventScroll: true });
    place?.scrollIntoView({ block: "nearest" });
  }, [questions, known, editing]);

  const busy = (id: string) => actions.pending === `answer:${id}`;
  const correct = (id: string, label: string) => (
    <Button
      variant="ghost"
      size="icon-sm"
      data-correct={id}
      aria-label={`Correggi: ${label}`}
      title="Correggi"
      onClick={() => setEditing(id)}
      // 44px to touch around the 32px pencil, without making the row taller.
      className="-me-2 text-ink-3 after:absolute after:-inset-1.5"
    >
      <Pencil className="size-4" aria-hidden />
    </Button>
  );
  const stop = (id: string) => {
    arrive.current = { on: id };
    setEditing(null);
  };

  const rows: { id: string; section: string; node: ReactNode }[] = [];
  const contact = dossier.citizen;
  const reach = [fullName(contact), contact.phone, contact.email].filter(Boolean).join(" · ");
  const contactLabel = "Nome e recapiti";
  rows.push({
    id: CONTACT,
    section: "Cittadino",
    node:
      editing === CONTACT ? (
        <ContactForm
          contact={contact}
          busy={busy(CONTACT)}
          onSave={(value) => save(CONTACT, { type: "contact", contact: value })}
          onCancel={() => stop(CONTACT)}
        />
      ) : (
        <Line question={contactLabel} action={correct(CONTACT, contactLabel)}>
          {reach || <span className="font-normal text-ink-3">Non indicati</span>}
        </Line>
      ),
  });
  if (!dossier.practice)
    rows.push({
      id: PRACTICE,
      section: "Pratica",
      node: (
        <PracticePick
          busy={busy(PRACTICE)}
          onSave={(practiceId) => save(PRACTICE, { type: "practice", practiceId })}
        />
      ),
    });
  const members = known.find((entry) => entry.question.kind === "members");
  for (const { question, value } of known) {
    const { id } = question;
    // How many they are and who they are is one correction: the count follows the people.
    const target =
      id === "household_count" && value !== null && members?.value ? members.question.id : id;
    const text = answers.get(id)?.answer;
    const saveAnswer = (next: AnswerValue, seen?: string) =>
      save(id, { type: "answer", questionId: id, value: next }, seen);
    rows.push({
      id,
      section: question.section,
      node:
        value === null ? (
          <Ask
            key={id}
            question={question}
            interview={known}
            applicant={contact}
            busy={busy(id)}
            onSave={saveAnswer}
            onSkip={
              question.required ? undefined : () => void save(id, { type: "skip", questionId: id })
            }
          />
        ) : editing === id ? (
          <Correct
            key={id}
            question={question}
            value={value}
            interview={known}
            caseId={dossier.id}
            version={dossier.updatedAt}
            busy={busy(id)}
            onSave={saveAnswer}
            onCancel={() => stop(id)}
          />
        ) : (
          <Line question={question.prompt} action={correct(target, question.prompt)}>
            {text || <span className="font-normal text-ink-3">Non indicato</span>}
          </Line>
        ),
    });
  }
  if (!questions)
    for (const answer of dossier.answers)
      rows.push({
        id: answer.questionId,
        section: answer.section,
        node: <Line question={answer.question}>{answer.answer}</Line>,
      });

  const intake = dossier.status === "intake";
  const complete = intake && dossier.practice && questions && open.length === 0;
  return (
    <section
      ref={section}
      id="answers-section"
      aria-labelledby="answers-title"
      tabIndex={-1}
      className="scroll-mt-20 outline-none"
    >
      <SectionHeader
        id="answers-title"
        title={atDesk && intake ? "Domande" : "Risposte"}
        actions={
          <p role="status" className="tabular text-sm text-ink-3">
            {open.length > 0
              ? plural("it", open.length, {
                  one: "{n} da completare",
                  other: "{n} da completare",
                })
              : ""}
          </p>
        }
      />
      {atDesk && intake && (
        <p className="mt-2 text-sm text-ink-3">
          Ogni risposta si salva da sola. Prima di iniziare consegna l’
          <Link
            href="/privacy"
            target="_blank"
            rel="noopener"
            className="font-medium text-stamp hover:underline"
          >
            informativa privacy
          </Link>
          .
        </p>
      )}
      {interview.status === "error" && !interview.data && (
        <p role="alert" className="mt-3 flex flex-wrap items-center gap-2 text-sm text-ink-2">
          Le domande non si caricano: {interview.error.message}
          <Button size="sm" variant="secondary" onClick={() => reload()}>
            Riprova
          </Button>
        </p>
      )}
      <Groups rows={rows} />
      {complete && (
        <div
          data-finish
          className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-md bg-ok-wash px-4 py-3"
        >
          <p className="flex min-w-0 items-center gap-2 font-semibold text-ok">
            <Check className="size-4 shrink-0" aria-hidden />
            Domande complete
          </p>
          <Button
            loading={actions.pending === "update"}
            onClick={() => void actions.update({ status: "in_review" })}
          >
            Inizia la revisione
            <ArrowRight className="rtl-flip size-4" aria-hidden />
          </Button>
        </div>
      )}
    </section>
  );
}

type Entries = { question: Question; value: AnswerValue | null }[];

/** Taps that answer on their own; everything else is typed and confirmed. */
const isTap = (question: Question) =>
  question.kind === "yes_no" ||
  (question.kind === "single_choice" && (question.options?.length ?? 0) <= CHIPS_MAX);
const CHIPS_MAX = 7;

/** A question nobody has answered yet. */
function Ask({
  question,
  interview,
  applicant,
  busy,
  onSave,
  onSkip,
}: {
  question: Question;
  interview: Entries;
  applicant: Applicant;
  busy: boolean;
  onSave: (value: AnswerValue) => Promise<boolean>;
  onSkip?: () => void;
}) {
  // One person living alone, already named: the row is complete as it opens.
  const [draft, setDraft] = useState<AnswerValue | null>(() =>
    question.kind === "members"
      ? membersFrom(householdDrafts(question, interview, applicant), new Date().getFullYear())
          .members
      : null,
  );
  const tap = isTap(question);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!busy && draft !== null) void onSave(draft);
  };
  return (
    <form
      onSubmit={submit}
      data-ask={question.id}
      className="grid scroll-mt-20 scroll-mb-24 gap-3 px-4 py-3.5"
    >
      <Prompt question={question} busy={busy} />
      <Answer
        question={question}
        interview={interview}
        applicant={applicant}
        value={draft}
        onChange={(value) => {
          if (busy) return;
          setDraft(value);
          if (tap && value !== null) void onSave(value);
        }}
      >
        {!tap && (
          <Button
            type="submit"
            size="md"
            loading={busy}
            disabled={draft === null}
            className="shrink-0"
          >
            Salva
          </Button>
        )}
        {onSkip && (
          <Button variant="ghost" disabled={busy} onClick={onSkip} type="button">
            Salta
          </Button>
        )}
      </Answer>
    </form>
  );
}

function Prompt({ question, busy }: { question: Question; busy: boolean }) {
  return (
    <div className="flex items-start gap-2.5">
      {busy ? (
        <Spinner className="mt-1 size-4 shrink-0 text-stamp" />
      ) : (
        <span
          aria-hidden
          className="mt-1 size-4 shrink-0 rounded-full border-[1.5px] border-dashed border-line-field"
        />
      )}
      <div className="min-w-0">
        <p id={`q-${question.id}`} className="font-semibold">
          {question.prompt}
        </p>
        {question.help && <p className="mt-0.5 text-sm text-ink-3">{question.help}</p>}
      </div>
    </div>
  );
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** An answer being corrected: the new value, and what it does to the checklist before saving. */
function Correct({
  question,
  value,
  interview,
  caseId,
  version,
  busy,
  onSave,
  onCancel,
}: {
  question: Question;
  value: AnswerValue;
  interview: Entries;
  caseId: string;
  version: string;
  busy: boolean;
  onSave: (value: AnswerValue, seen: string) => Promise<boolean>;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState<AnswerValue | null>(value);
  const changed = draft !== null && !same(draft, value);
  const effect = usePreview(caseId, question.id, changed ? draft : null, version);
  const ready = effect.data !== null;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (busy || draft === null || !effect.data) return;
        void onSave(draft, effect.data.updatedAt);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        onCancel();
      }}
      className="grid scroll-mt-20 gap-3 bg-paper px-4 py-3.5"
    >
      <p id={`q-${question.id}`} className="font-semibold">
        {question.prompt}
      </p>
      <Answer
        question={question}
        interview={interview}
        value={draft}
        onChange={(next) => !busy && setDraft(next)}
        autoFocus
      />
      <div aria-live="polite">
        {effect.error ? (
          <p className="text-sm font-medium text-danger">{effect.error}</p>
        ) : effect.data ? (
          <Effect effect={effect.data} questionId={question.id} stale={effect.loading} />
        ) : effect.loading ? (
          <p className="flex items-center gap-2 text-sm text-ink-3">
            <Spinner className="size-3.5" /> Vedo cosa cambia…
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" loading={busy} disabled={!ready || effect.loading}>
          Conferma
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onCancel}>
          Annulla
        </Button>
      </div>
    </form>
  );
}

const PREVIEW_DELAY = 250;

function usePreview(
  caseId: string,
  questionId: string,
  value: AnswerValue | null,
  version: string,
) {
  const wanted = value === null ? null : `${version}\u0000${JSON.stringify(value)}`;
  const [result, setResult] = useState<{
    of: string;
    data: AnswersPreview | null;
    error: string | null;
  } | null>(null);
  useEffect(() => {
    if (wanted === null) return;
    const controller = new AbortController();
    const [seen, body] = wanted.split("\u0000") as [string, string];
    const timer = window.setTimeout(() => {
      apiFetch<AnswersPreview>(`/api/cases/${encodeURIComponent(caseId)}/answers/preview`, {
        method: "POST",
        body: {
          expectedUpdatedAt: seen,
          change: { type: "answer", questionId, value: JSON.parse(body) as AnswerValue },
        },
        signal: controller.signal,
      }).then(
        (data) => setResult({ of: wanted, data, error: null }),
        (error: unknown) => {
          if (controller.signal.aborted) return;
          setResult({
            of: wanted,
            data: null,
            error:
              error instanceof ApiRequestError ? error.message : "Anteprima non riuscita. Riprova.",
          });
        },
      );
    }, PREVIEW_DELAY);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [caseId, questionId, wanted]);
  if (wanted === null) return { data: null, error: null, loading: false };
  const loading = result?.of !== wanted;
  // The last effect stays, dimmed, while the next one is worked out: no jumping under the hand.
  return { data: result?.data ?? null, error: loading ? null : (result?.error ?? null), loading };
}

function Effect({
  effect,
  questionId,
  stale,
}: {
  effect: AnswersPreview;
  questionId: string;
  stale: boolean;
}) {
  const main = effect.changes.find((change) => change.questionId === questionId);
  const others = effect.changes.filter((change) => change !== main);
  const files = effect.removed.reduce((sum, item) => sum + item.documents, 0);
  const still = !effect.added.length && !effect.removed.length;
  return (
    <div
      className={cn(
        "grid gap-1.5 border-s-2 border-stamp ps-3 text-sm transition-opacity duration-150",
        stale && "opacity-50",
      )}
    >
      {main && (
        <p className="font-semibold">
          <Change previous={main.previous} next={main.next} />
        </p>
      )}
      {others.map((change) => (
        <p key={change.questionId} className="text-ink-2">
          {change.question.replace(/[?.:]$/, "")}:{" "}
          <Change previous={change.previous} next={change.next} />
        </p>
      ))}
      {effect.added.length > 0 && (
        <EffectList
          title={
            effect.added.length === 1 ? "Si aggiunge ai documenti" : "Si aggiungono ai documenti"
          }
          icon="add"
          items={effect.added}
        />
      )}
      {effect.removed.length > 0 && (
        <EffectList
          title={effect.removed.length === 1 ? "Non serve più" : "Non servono più"}
          icon="remove"
          items={effect.removed}
        />
      )}
      {files > 0 && (
        <p className="text-ink-2">
          {files === 1
            ? "Il file già caricato resta nel fascicolo, tra i non abbinati."
            : `I ${files} file già caricati restano nel fascicolo, tra i non abbinati.`}
        </p>
      )}
      {effect.questions.length > 0 && (
        <p className="text-ink-2">
          Da chiedere: {effect.questions.map((question) => question.replace(/[.:]$/, "")).join(" ")}
        </p>
      )}
      {still && <p className="text-ink-2">I documenti richiesti non cambiano.</p>}
      {effect.reopensReview && (
        <p className="font-medium text-warn">La pratica era pronta: torna in revisione.</p>
      )}
    </div>
  );
}

/** «3 → 4», read out as «da 3 a 4». */
export function Change({ previous, next }: { previous: string | null; next: string | null }) {
  if (previous === null) return <span dir="auto">{next}</span>;
  return (
    <span dir="auto">
      <span className="sr-only">da </span>
      <span className="text-ink-3">{previous}</span>
      <span aria-hidden> → </span>
      <span className="sr-only"> a </span>
      {next ?? "da chiedere di nuovo"}
    </span>
  );
}

const EFFECT_SHOWN = 5;

function EffectList({
  title,
  icon,
  items,
}: {
  title: string;
  icon: "add" | "remove";
  items: AnswersPreview["added"];
}) {
  const Icon = icon === "add" ? Plus : Minus;
  const rest = items.length - EFFECT_SHOWN;
  const shown = rest > 1 ? items.slice(0, EFFECT_SHOWN) : items;
  return (
    <div>
      <p className="text-ink-3">{title}</p>
      <ul>
        {shown.map((item, index) => (
          <li key={index} className="flex items-start gap-1.5">
            <Icon
              className={cn("mt-1 size-3.5 shrink-0", icon === "add" ? "text-stamp" : "text-ink-3")}
              aria-hidden
            />
            <span className={cn("min-w-0", icon === "remove" && "text-ink-2")}>
              {withMember(item)}
              {!item.required && <span className="text-ink-3"> (facoltativo)</span>}
            </span>
          </li>
        ))}
        {rest > 1 && <li className="ps-5 text-ink-3">e altri {rest}</li>}
      </ul>
    </div>
  );
}

function householdDrafts(question: Question, interview: Entries, applicant?: Applicant) {
  const stored = interview.find((entry) => entry.question.id === question.id)?.value;
  const count = interview.find((entry) => entry.question.id === "household_count")?.value;
  return memberDrafts(
    (stored ?? []) as MemberInput[],
    typeof count === "number" ? count : null,
    applicant,
  );
}

/** The control for a question, whatever its kind. `value` null: nothing valid yet. */
function Answer({
  question,
  interview,
  applicant,
  value,
  onChange,
  autoFocus = false,
  children,
}: {
  question: Question;
  interview: Entries;
  applicant?: Applicant;
  value: AnswerValue | null;
  onChange: (value: AnswerValue | null) => void;
  autoFocus?: boolean;
  /** «Salva» and «Salta», beside the control. */
  children?: ReactNode;
}) {
  const label = `q-${question.id}`;
  const options = question.options ?? [];
  if (question.kind === "members") {
    return (
      <Household
        start={() => householdDrafts(question, interview, applicant)}
        labelledBy={label}
        autoFocus={autoFocus}
        onChange={onChange}
      >
        {children}
      </Household>
    );
  }
  if (isTap(question)) {
    const choices =
      question.kind === "yes_no"
        ? [
            { value: true, label: "Sì" },
            { value: false, label: "No" },
          ]
        : options;
    return (
      <div role="group" aria-labelledby={label} className="flex flex-wrap items-center gap-2">
        {choices.map((choice, index) => (
          <Chip
            key={String(choice.value)}
            pressed={value === choice.value}
            onClick={() => onChange(choice.value)}
            autoFocus={autoFocus && (value === choice.value || (value === null && index === 0))}
          >
            {choice.label}
          </Chip>
        ))}
        {children}
      </div>
    );
  }
  if (question.kind === "multi_choice") {
    const picked = Array.isArray(value) ? (value as string[]) : [];
    const toggle = (option: string) => {
      const next = picked.includes(option)
        ? picked.filter((entry) => entry !== option)
        : option === NOBODY
          ? [NOBODY]
          : [...picked.filter((entry) => entry !== NOBODY), option];
      onChange(next.length || !question.required ? next : null);
    };
    return (
      <div role="group" aria-labelledby={label} className="flex flex-wrap items-center gap-2">
        {options.map((option, index) => (
          <Chip
            key={option.value}
            pressed={picked.includes(option.value)}
            onClick={() => toggle(option.value)}
            autoFocus={autoFocus && index === 0}
          >
            {option.label}
          </Chip>
        ))}
        {children}
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {question.kind === "single_choice" ? (
        <Select
          compact
          aria-labelledby={label}
          autoFocus={autoFocus}
          value={typeof value === "string" ? value : ""}
          onChange={(event) => onChange(event.target.value || null)}
          wrapperClassName="min-w-0 basis-72"
        >
          <option value="">Scegli…</option>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
      ) : question.kind === "number" ? (
        <Input
          type="number"
          inputMode="numeric"
          aria-labelledby={label}
          autoFocus={autoFocus}
          onFocus={(event) => event.target.select()}
          defaultValue={typeof value === "number" ? value : ""}
          min={question.min}
          max={question.max}
          step={1}
          onChange={(event) => {
            const typed = event.target.value;
            onChange(typed === "" || !Number.isInteger(Number(typed)) ? null : Number(typed));
          }}
          className="tabular h-10 w-24"
        />
      ) : (
        <Input
          type={question.kind === "date" ? "date" : "text"}
          aria-labelledby={label}
          autoFocus={autoFocus}
          autoComplete="off"
          defaultValue={typeof value === "string" ? value : ""}
          maxLength={question.max}
          onChange={(event) => onChange(event.target.value.trim() || null)}
          className={cn("h-10 min-w-0", question.kind === "date" ? "w-44" : "flex-1 basis-72")}
        />
      )}
      {children}
    </div>
  );
}

function Chip({
  pressed,
  children,
  onClick,
  autoFocus,
}: {
  pressed: boolean;
  children: ReactNode;
  onClick: () => void;
  autoFocus?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      autoFocus={autoFocus}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-10 max-w-full items-center gap-1.5 rounded-sm border px-3.5 py-1.5 text-start text-body-sm transition-[background-color,border-color,transform] duration-100 active:scale-[0.98] max-lg:min-h-11",
        pressed
          ? "border-stamp bg-stamp-wash font-semibold text-stamp"
          : "border-line-field bg-surface text-ink hover:bg-sunk",
      )}
    >
      {pressed && <Check className="size-3.5 shrink-0" strokeWidth={3} aria-hidden />}
      {children}
    </button>
  );
}

const ROLES = {
  coniuge: "Coniuge",
  figlio: "Figlio/a",
  genitore: "Genitore",
  altro: "Altra persona",
} as const;
const PROBLEM: Record<MemberProblem["field"], string> = {
  role: "scegli chi è",
  firstName: "scrivi il nome",
  yearText: "controlla l’anno di nascita",
};

/** The people of the household in rows, as on the paper form: who, name, surname, year. */
function Household({
  start,
  labelledBy,
  autoFocus,
  onChange,
  children,
}: {
  start: () => MemberDraft[];
  labelledBy: string;
  autoFocus: boolean;
  onChange: (value: MemberInput[] | null) => void;
  children?: ReactNode;
}) {
  const [drafts, setDrafts] = useState(start);
  const counter = useRef(0);
  const list = useRef<HTMLUListElement>(null);
  const year = new Date().getFullYear();
  const { problem } = membersFrom(drafts, year);
  const change = (next: MemberDraft[]) => {
    setDrafts(next);
    onChange(membersFrom(next, year).members);
  };
  const edit = (key: string, patch: Partial<MemberDraft>) =>
    change(drafts.map((draft) => (draft.key === key ? { ...draft, ...patch } : draft)));
  const waiting = problem ? drafts.findIndex((draft) => draft.key === problem.key) : -1;
  return (
    <div role="group" aria-labelledby={labelledBy} className="grid gap-3">
      <ul ref={list} className="grid gap-2.5 max-sm:gap-4">
        {drafts.map((draft, index) => {
          const applicant = draft.role === "richiedente";
          const who = draft.firstName.trim() || `persona ${index + 1}`;
          return (
            <li
              key={draft.key}
              className="grid grid-cols-[minmax(0,1fr)_5.5rem_2.5rem] gap-2 sm:grid-cols-[9rem_minmax(0,1fr)_minmax(0,1fr)_5.5rem_2.5rem]"
            >
              {applicant ? (
                <p className="flex min-h-10 items-center text-body-sm text-ink-2 max-sm:col-span-3">
                  Richiedente
                </p>
              ) : (
                <Select
                  compact
                  aria-label={`Chi è ${who}`}
                  value={draft.role}
                  onChange={(event) =>
                    edit(draft.key, { role: event.target.value as MemberDraft["role"] })
                  }
                  wrapperClassName="max-sm:col-span-2"
                >
                  <option value="">Chi è…</option>
                  {Object.entries(ROLES).map(([role, label]) => (
                    <option key={role} value={role}>
                      {label}
                    </option>
                  ))}
                </Select>
              )}
              <Input
                aria-label={`Nome di ${who}`}
                placeholder="Nome"
                value={draft.firstName}
                maxLength={80}
                autoComplete="off"
                autoFocus={autoFocus && index === 0}
                onChange={(event) => edit(draft.key, { firstName: event.target.value })}
                className="h-10 max-sm:col-span-3 max-sm:row-start-2"
              />
              <Input
                aria-label={`Cognome di ${who}`}
                placeholder="Cognome"
                value={draft.lastName}
                maxLength={80}
                autoComplete="off"
                onChange={(event) => edit(draft.key, { lastName: event.target.value })}
                className="h-10 max-sm:col-span-1 max-sm:row-start-3"
              />
              <Input
                aria-label={`Anno di nascita di ${who}`}
                placeholder="Anno"
                value={draft.yearText}
                inputMode="numeric"
                autoComplete="off"
                onChange={(event) =>
                  edit(draft.key, { yearText: event.target.value.replace(/\D/g, "").slice(0, 4) })
                }
                className="tabular h-10 max-sm:col-span-2 max-sm:row-start-3"
              />
              {!applicant && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Togli ${who}`}
                  onClick={() => {
                    change(drafts.filter((other) => other.key !== draft.key));
                    requestAnimationFrame(() =>
                      list.current?.querySelector<HTMLElement>("li:last-child input")?.focus(),
                    );
                  }}
                  className="text-ink-3 max-sm:col-start-3 max-sm:row-start-1"
                >
                  <Trash2 className="size-4" aria-hidden />
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        {drafts.length < MAX_MEMBERS && (
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              counter.current += 1;
              change([...drafts, emptyDraft(`added-${counter.current}`)]);
              requestAnimationFrame(() =>
                list.current?.querySelector<HTMLElement>("li:last-child select")?.focus(),
              );
            }}
          >
            <UserPlus className="size-4" aria-hidden />
            Aggiungi persona
          </Button>
        )}
        {children}
        {problem && (
          <p className="text-sm text-ink-3">
            {drafts[waiting]?.firstName.trim() || `Persona ${waiting + 1}`}:{" "}
            {PROBLEM[problem.field]}.
          </p>
        )}
      </div>
    </div>
  );
}

function ContactForm({
  contact,
  busy,
  onSave,
  onCancel,
}: {
  contact: CaseDossier["citizen"];
  busy: boolean;
  onSave: (value: CitizenContact) => Promise<boolean>;
  onCancel: () => void;
}) {
  const field = (
    name: "firstName" | "lastName" | "phone" | "email",
    label: string,
    type = "text",
  ) => (
    <label className="grid gap-1 text-sm text-ink-2">
      {label}
      <Input
        name={name}
        type={type}
        defaultValue={contact[name] ?? ""}
        autoComplete="off"
        autoFocus={name === "firstName"}
        required={name === "firstName" || name === "lastName"}
        maxLength={name === "email" ? 200 : name === "phone" ? 30 : 80}
        className="h-10"
      />
    </label>
  );
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const text = (name: string) => String(form.get(name) ?? "").trim();
        void onSave({
          firstName: text("firstName"),
          lastName: text("lastName"),
          ...(text("phone") ? { phone: text("phone") } : {}),
          ...(text("email") ? { email: text("email") } : {}),
        });
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        onCancel();
      }}
      className="grid gap-3 bg-paper px-4 py-3.5"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {field("firstName", "Nome")}
        {field("lastName", "Cognome")}
        {field("phone", "Telefono", "tel")}
        {field("email", "Email", "email")}
      </div>
      <div className="flex gap-2">
        <Button type="submit" size="sm" loading={busy}>
          Salva
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onCancel}>
          Annulla
        </Button>
      </div>
    </form>
  );
}

function PracticePick({
  busy,
  onSave,
}: {
  busy: boolean;
  onSave: (practiceId: PracticeId) => Promise<boolean>;
}) {
  const practices = useResource<PracticeSummary[]>("/api/practices?lang=it");
  const list = (practices.data ?? []).filter((entry) => entry.availability !== "coming_soon");
  return (
    <div data-ask={PRACTICE} className="grid gap-3 px-4 py-3.5">
      <p id="q-practice" className="flex items-center gap-2.5 font-semibold">
        {busy && <Spinner className="size-4 text-stamp" />}
        Di quale pratica ha bisogno?
      </p>
      {practices.status === "error" && (
        <p role="alert" className="flex items-center gap-2 text-sm text-ink-2">
          Elenco non disponibile.
          <Button size="sm" variant="secondary" onClick={() => practices.reload()}>
            Riprova
          </Button>
        </p>
      )}
      <div role="group" aria-labelledby="q-practice" className="flex flex-wrap gap-2">
        {list.map((practice) => (
          <Chip key={practice.id} pressed={false} onClick={() => !busy && void onSave(practice.id)}>
            {practice.name}
          </Chip>
        ))}
      </div>
    </div>
  );
}
