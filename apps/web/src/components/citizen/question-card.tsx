"use client";

import { Check, ChevronDown, MessageCircleQuestion, Minus, Plus } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { AnswerValue, MemberInput, Question } from "@avanti/contracts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { useOpenAssistant } from "@/lib/citizen/assistant";
import type { CitizenMessages, Widen } from "@/lib/citizen/messages-core";
import type { CitizenCaseApi } from "@/lib/citizen/use-citizen-case";
import { cn } from "@/lib/cn";
import { Bidi } from "./bidi";
import { handAnswer } from "./chat-bubble";
import { MembersEditor } from "./members-editor";

type Props = {
  api: CitizenCaseApi;
  question: Question;
  m: Widen<CitizenMessages>;
  initial?: AnswerValue;
  /** Household size already stated by the citizen, to pre-create the right number of rows. */
  expectedMembers?: number;
  /** Roles understood from free text ("vivo con mia madre"), used to prefill those rows. */
  expectedRoles?: MemberInput["role"][];
  /** Move focus to the question when it replaces a previous one (not on first page load). */
  autoFocus?: boolean;
};

/**
 * One question at a time, with the input that fits its kind. Choice answers submit on tap:
 * fewer steps for people who struggle with forms.
 */
export function QuestionCard({
  api,
  question,
  m,
  initial,
  expectedMembers,
  expectedRoles,
  autoFocus,
}: Props) {
  const titleId = useId();
  const errorId = `${titleId}-error`;
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const busy = api.pending === "answer" || api.pending === "skip";

  useEffect(() => {
    if (autoFocus) titleRef.current?.focus({ preventScroll: true });
  }, [autoFocus]);

  async function answer(value: AnswerValue) {
    setLocalError(null);
    await api.turn({ type: "answer", questionId: question.id, value }, "answer");
  }

  const helpers = (
    <>
      {question.help && <WhyWeAsk label={m.interview.why}>{question.help}</WhyWeAsk>}
      <AskAbout questionId={question.id} label={m.assistant.askAboutQuestion} />
    </>
  );

  return (
    <section
      key={question.id}
      aria-labelledby={titleId}
      className="animate-rise rounded-lg bg-surface p-5 ring-1 ring-line-strong sm:p-6"
    >
      <p className="text-sm font-medium text-stamp">
        <Bidi text={question.section} />
      </p>
      {/* The one place the question is read: the bubble above does not repeat it. */}
      <h2
        id={titleId}
        ref={titleRef}
        tabIndex={-1}
        className={cn(
          "mt-1 font-display font-semibold tracking-[-0.015em] text-balance outline-none",
          // A long question («…al 31 dicembre 2025, anche all'estero?») ran to four lines and
          // pushed the keys under the fold: it steps down to 22 px.
          Array.from(question.prompt).length > 70
            ? "text-[1.375rem] leading-[1.25]"
            : "text-[clamp(1.375rem,6vw,1.75rem)] leading-tight",
        )}
      >
        <Bidi text={question.prompt} />
      </h2>

      <div className="mt-5">
        {(question.kind === "single_choice" || question.kind === "yes_no") && (
          <ChoiceList
            options={
              question.kind === "yes_no"
                ? [
                    { value: "true", label: m.common.yes },
                    { value: "false", label: m.common.no },
                  ]
                : (question.options ?? [])
            }
            labelledBy={titleId}
            pair={question.kind === "yes_no"}
            pendingValue={busy ? chosen : null}
            disabled={busy}
            selected={initial === undefined ? null : String(initial)}
            onChoose={(value) => {
              setChosen(value);
              void answer(question.kind === "yes_no" ? value === "true" : value);
            }}
          />
        )}
        {question.kind === "multi_choice" && (
          <MultiChoice
            question={question}
            m={m}
            busy={busy}
            initial={initial}
            onSubmit={answer}
            onInvalid={setLocalError}
            labelledBy={titleId}
            errorId={localError ? errorId : undefined}
          />
        )}
        {(question.kind === "number" || question.kind === "text" || question.kind === "date") && (
          <ValueInput
            question={question}
            m={m}
            busy={busy}
            initial={initial}
            onSubmit={answer}
            onInvalid={setLocalError}
            errorId={localError ? errorId : undefined}
          />
        )}
        {question.kind === "members" && (
          <MembersEditor
            m={m}
            busy={busy}
            initial={Array.isArray(initial) ? (initial as MemberInput[]) : []}
            expected={expectedMembers}
            expectedRoles={expectedRoles}
            onSubmit={(members) => void answer(members)}
          />
        )}
      </div>

      {localError && (
        <p id={errorId} role="alert" className="mt-3 text-sm font-medium text-danger">
          {localError}
        </p>
      )}

      {/* After the answer keys: the thumb goes to them first, the explanations come second. */}
      <div className="mt-2">{helpers}</div>

      {!question.required && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void api.turn({ type: "skip", questionId: question.id }, "skip")}
          className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-sm text-ink-2 underline underline-offset-2 hover:text-ink disabled:opacity-50"
        >
          {m.interview.skip}
          {api.pending === "skip" && <Spinner className="size-4" />}
        </button>
      )}
    </section>
  );
}

function WhyWeAsk({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="mt-2">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1 rounded-sm text-sm font-semibold text-stamp"
      >
        {label}
        <ChevronDown
          className={cn("size-4 transition-transform duration-200", open && "rotate-180")}
          aria-hidden
        />
      </button>
      {open && (
        <p id={id} className="mt-2 animate-fade-in rounded-sm bg-sunk px-3 py-2.5 text-ink-2">
          {children}
        </p>
      )}
    </div>
  );
}

function ChoiceList({
  options,
  onChoose,
  pendingValue,
  disabled,
  selected,
  labelledBy,
  pair,
}: {
  labelledBy: string;
  options: { value: string; label: string; hint?: string }[];
  onChoose: (value: string) => void;
  pendingValue: string | null;
  disabled: boolean;
  selected: string | null;
  /** Sì / No: two big keys side by side instead of a list. */
  pair: boolean;
}) {
  return (
    <div
      role="group"
      aria-labelledby={labelledBy}
      className={cn("grid gap-2.5", pair && "grid-cols-2")}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          disabled={disabled}
          aria-pressed={selected === option.value}
          onClick={(event) => {
            // The words travel to the bubble that records them (chat-bubble.tsx).
            const words = event.currentTarget.querySelector("[data-answer]");
            handAnswer(words ?? event.currentTarget, option.label);
            onChoose(option.value);
          }}
          className={cn(
            "group flex w-full items-center gap-3.5 rounded-(--radius-touch) bg-surface px-4 text-start ring-1 ring-line-strong transition-[background-color,box-shadow,transform] duration-150 ease-(--ease-out) ring-inset",
            "hover:bg-sunk active:scale-[0.97] active:bg-stamp-wash disabled:cursor-wait",
            "aria-pressed:bg-stamp-wash aria-pressed:ring-2 aria-pressed:ring-stamp",
            pair ? "min-h-16 justify-center text-center text-xl" : "min-h-14 py-3 text-lg",
            pendingValue === option.value && "bg-stamp-wash ring-2 ring-stamp",
          )}
        >
          {!pair && (
            <span
              aria-hidden
              className={cn(
                "relative grid size-6 shrink-0 place-items-center rounded-full bg-surface ring-2 ring-line-field transition-[background-color,box-shadow] duration-150 ring-inset group-aria-pressed:bg-stamp group-aria-pressed:ring-stamp",
                pendingValue === option.value && "bg-stamp ring-stamp",
              )}
            >
              {pendingValue === option.value ? (
                // The tick at once; the spinner only if the server is slow.
                <>
                  <Check className="size-3.5 text-on-stamp" strokeWidth={3.5} />
                  <span className="cz-late absolute inset-0 grid place-items-center rounded-full bg-stamp">
                    <Spinner className="size-4 text-on-stamp" />
                  </span>
                </>
              ) : (
                <Check
                  className="size-3.5 scale-0 text-on-stamp transition-transform duration-200 ease-(--ease-out) group-aria-pressed:scale-100"
                  strokeWidth={3.5}
                />
              )}
            </span>
          )}
          <span className={cn("min-w-0", !pair && "flex-1")}>
            <span data-answer className="block font-semibold">
              {option.label}
            </span>
            {option.hint && (
              <span className="mt-0.5 block text-base font-normal text-ink-3">{option.hint}</span>
            )}
          </span>
          {pair && pendingValue === option.value && (
            <span className="relative grid size-5 place-items-center text-stamp">
              <Check className="absolute size-5 animate-check-in" strokeWidth={3} aria-hidden />
              <span className="cz-late absolute inset-0 grid place-items-center bg-stamp-wash">
                <Spinner className="size-5" />
              </span>
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

/** The «Nessuno» option of a members question (`NOBODY` in @avanti/core). */
const NOBODY = "none";

function MultiChoice({
  question,
  m,
  busy,
  initial,
  onSubmit,
  onInvalid,
  labelledBy,
  errorId,
}: {
  question: Question;
  m: Widen<CitizenMessages>;
  busy: boolean;
  initial?: AnswerValue;
  onSubmit: (value: AnswerValue) => Promise<void>;
  onInvalid: (message: string | null) => void;
  labelledBy: string;
  errorId?: string;
}) {
  const [values, setValues] = useState<string[]>(
    Array.isArray(initial)
      ? (initial as unknown[]).filter((v): v is string => typeof v === "string")
      : [],
  );
  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (question.required && values.length === 0) return onInvalid(m.interview.selectAtLeastOne);
    void onSubmit(values);
  }
  return (
    <form onSubmit={submit} className="grid gap-2">
      <div
        role="group"
        aria-labelledby={labelledBy}
        aria-describedby={errorId}
        className="grid gap-2"
      >
        {(question.options ?? []).map((option) => {
          const checked = values.includes(option.value);
          return (
            <label
              key={option.value}
              className={cn(
                "group flex min-h-14 cursor-pointer items-center gap-3.5 rounded-(--radius-touch) bg-surface px-4 py-3 text-lg ring-1 ring-line-strong transition-[background-color,transform] duration-150 ease-(--ease-out) ring-inset active:scale-[0.98] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-stamp",
                checked && "bg-stamp-wash ring-2 ring-stamp",
              )}
            >
              <input
                type="checkbox"
                checked={checked}
                onChange={(e) => {
                  onInvalid(null);
                  // «Nessuno» and a person exclude each other: picking one clears the other.
                  setValues((list) =>
                    !e.target.checked
                      ? list.filter((v) => v !== option.value)
                      : option.value === NOBODY
                        ? [NOBODY]
                        : [...list.filter((v) => v !== NOBODY), option.value],
                  );
                }}
                className="peer sr-only"
              />
              <span
                aria-hidden
                className="grid size-6 shrink-0 place-items-center rounded-md bg-surface ring-2 ring-line-field transition-[background-color,box-shadow] duration-150 ring-inset peer-checked:bg-stamp peer-checked:ring-stamp"
              >
                <Check
                  className="size-4 scale-0 text-on-stamp transition-transform duration-200 ease-(--ease-out) group-has-[:checked]:scale-100"
                  strokeWidth={3.5}
                />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{option.label}</span>
                {option.hint && (
                  <span className="mt-0.5 block text-base text-ink-3">{option.hint}</span>
                )}
              </span>
            </label>
          );
        })}
      </div>
      <Button
        type="submit"
        size="lg"
        loading={busy}
        className="ticket-btn mt-2 min-h-14 w-full rounded-(--radius-touch) text-[1.0625rem]"
      >
        {m.common.continue}
      </Button>
    </form>
  );
}

function ValueInput({
  question,
  m,
  busy,
  initial,
  onSubmit,
  onInvalid,
  errorId,
}: {
  question: Question;
  m: Widen<CitizenMessages>;
  busy: boolean;
  initial?: AnswerValue;
  onSubmit: (value: AnswerValue) => Promise<void>;
  onInvalid: (message: string | null) => void;
  errorId?: string;
}) {
  // Numbers start empty: a prefilled 0 would let a quick tap submit an answer nobody gave.
  const [value, setValue] = useState(
    typeof initial === "string" || typeof initial === "number" ? String(initial) : "",
  );
  const isNumber = question.kind === "number";

  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const trimmed = value.trim();
    if (!trimmed) return question.required ? onInvalid(m.interview.required) : undefined;
    if (isNumber) {
      const n = Number(trimmed.replace(",", "."));
      const outOfRange =
        (question.min !== undefined && n < question.min) ||
        (question.max !== undefined && n > question.max);
      if (!Number.isFinite(n) || outOfRange) return onInvalid(m.interview.numberInvalid);
      return void onSubmit(n);
    }
    void onSubmit(trimmed);
  }

  const step = (delta: number) => {
    onInvalid(null);
    setValue((current) => {
      const base =
        current.trim() === ""
          ? (question.min ?? 0) - (delta > 0 ? delta : 0)
          : Number(current) || 0;
      const n = base + delta;
      const clamped = Math.min(question.max ?? Infinity, Math.max(question.min ?? 0, n));
      return String(clamped);
    });
  };

  return (
    <form onSubmit={submit} className="grid gap-3">
      {isNumber ? (
        <div className="flex items-center gap-2" dir="ltr">
          <Button
            type="button"
            variant="secondary"
            size="icon"
            className="size-14"
            onClick={() => step(-1)}
            aria-label={m.common.decrease}
          >
            <Minus className="size-5" />
          </Button>
          <Input
            value={value}
            onChange={(e) => {
              onInvalid(null);
              setValue(e.target.value);
            }}
            inputMode="numeric"
            name="answer"
            autoComplete="off"
            placeholder={question.min !== undefined ? String(question.min) : "0"}
            aria-label={question.prompt}
            aria-invalid={errorId ? true : undefined}
            aria-describedby={errorId}
            className="tabular h-14 flex-1 text-center font-display text-2xl font-semibold"
          />
          <Button
            type="button"
            variant="secondary"
            size="icon"
            className="size-14"
            onClick={() => step(1)}
            aria-label={m.common.increase}
          >
            <Plus className="size-5" />
          </Button>
        </div>
      ) : (
        <Input
          type={question.kind === "date" ? "date" : "text"}
          value={value}
          onChange={(e) => {
            onInvalid(null);
            setValue(e.target.value);
          }}
          name="answer"
          autoComplete="off"
          aria-label={question.prompt}
          aria-invalid={errorId ? true : undefined}
          aria-describedby={errorId}
          className="h-14 text-lg"
          maxLength={2000}
        />
      )}
      <Button
        type="submit"
        size="lg"
        loading={busy}
        className="ticket-btn min-h-14 w-full rounded-(--radius-touch) text-[1.0625rem]"
      >
        {m.common.continue}
      </Button>
    </form>
  );
}

function AskAbout({ questionId, label }: { questionId: string; label: string }) {
  const open = useOpenAssistant();
  if (!open) return null;
  return (
    <button
      type="button"
      onClick={() => open({ questionId })}
      className="mt-2 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-stamp underline underline-offset-2"
    >
      <MessageCircleQuestion className="size-4" aria-hidden />
      {label}
    </button>
  );
}
