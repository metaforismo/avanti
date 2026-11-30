"use client";

import { useState } from "react";
import type { CitizenCase, Language } from "@avanti/contracts";
import { type CitizenMessages, type Widen } from "@/lib/citizen/messages-core";
import { interviewEstimate, remainingText } from "@/lib/citizen/view";

/** The "questions left" line, for the step header. */
export function RemainingQuestions({
  progress,
  language,
  m,
  section,
}: {
  progress: CitizenCase["progress"];
  language: Language;
  m: Widen<CitizenMessages>;
  /** Section of the question on screen, said instead of a long and vague count. */
  section?: string;
}) {
  const text = remainingText(interviewEstimate(progress).remaining, language, m, section);
  if (!text) return null;
  return (
    <p aria-hidden className="text-sm text-ink-3">
      {text}
    </p>
  );
}

/**
 * How far the interview is, 0–1, for the «Domande» segment of the header. While the citizen moves
 * forward it never goes back, even when an answer opens new questions; an edit that removes
 * answers may move it back. Null when the total is unknown.
 */
export function useInterviewShare(progress: CitizenCase["progress"]): number | null {
  const { percent } = interviewEstimate(progress);
  const answered = progress.questionsAnswered;
  const [bar, setBar] = useState({ answered, percent: percent ?? 0 });
  if (bar.answered !== answered) {
    const forward = answered > bar.answered;
    setBar({ answered, percent: forward ? Math.max(bar.percent, percent ?? 0) : (percent ?? 0) });
  }
  if (percent === null) return null;
  return Math.min(1, Math.max(bar.percent, 0) / 100);
}
