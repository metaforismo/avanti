"use client";

import { Check, Sparkles, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import type { CitizenMessages, Widen } from "@/lib/citizen/messages-core";
import type { Proposal } from "@/lib/citizen/conversation";
import { Bidi } from "./bidi";

/**
 * What the assistant understood, waiting for the citizen. Nothing here is an answer yet: each line
 * shows the citizen's own words it came from, and they confirm or drop it. To correct, they just
 * write it again ("no, siamo in cinque"): the conversation handles corrections.
 */
export function ProposalsCard({
  proposals,
  m,
  busy,
  onConfirm,
}: {
  proposals: Proposal[];
  m: Widen<CitizenMessages>;
  busy: boolean;
  onConfirm: (accept: string[], reject: string[]) => void;
}) {
  const [dropped, setDropped] = useState<string[]>([]);
  const { lines, details } = foldAccounts(proposals);
  // A line dropped takes the bank and type of its accounts with it.
  const droppedIds = dropped.flatMap((id) => [id, ...(details.get(id) ?? []).map((p) => p.id)]);
  const kept = proposals.filter((p) => !droppedIds.includes(p.id));
  if (proposals.length === 0) return null;
  // A quote helps only when it points at a few words. The first story is quoted whole for every
  // fact drawn from it, and it is already on screen just above.
  const quoted = new Map<string, number>();
  for (const p of proposals) quoted.set(p.evidence, (quoted.get(p.evidence) ?? 0) + 1);
  const showEvidence = (p: Proposal) =>
    p.evidence.length > 0 && p.evidence.length <= 140 && quoted.get(p.evidence) === 1;

  return (
    <section
      aria-labelledby="proposals-title"
      className="animate-rise rounded-lg bg-surface p-4 ring-1 ring-line-strong min-[360px]:p-5"
    >
      <h2 id="proposals-title" className="flex items-center gap-2 font-semibold">
        <Sparkles className="size-4 text-stamp" aria-hidden />
        {m.conversation.understoodTitle}
      </h2>
      {/* On a short screen the key must stay above the composer: the hint gives its line back. */}
      <p className="mt-0.5 text-sm text-ink-3 [@media(max-height:640px)]:sr-only">
        {m.conversation.understoodHint}
      </p>
      <ul className="mt-2 divide-y divide-line">
        {lines.map((proposal) => {
          const isDropped = dropped.includes(proposal.id);
          const accounts = details.get(proposal.id) ?? [];
          return (
            <li key={proposal.id} className="flex items-start gap-2 py-2">
              <div
                className={cn(
                  "min-w-0 flex-1 transition-opacity duration-150",
                  isDropped && "opacity-50",
                )}
              >
                <p className="text-[0.9375rem] text-ink-2">
                  <Bidi text={proposal.questionText} />
                </p>
                {/* bdi, not dir=auto on the line: a bare number would align it to the left in RTL. */}
                <p className="text-[1.0625rem] font-semibold break-words">
                  <bdi>{isDropped ? <s>{proposal.display}</s> : proposal.display}</bdi>
                  {accounts.length > 0 && (
                    <span className="text-[0.9375rem] font-normal text-ink-2">
                      {" · "}
                      {accountSummaries(accounts, m).map((summary, index) => (
                        <span key={summary.key}>
                          {index > 0 && ", "}
                          <bdi className="font-semibold text-ink">{summary.bank}</bdi>
                          {summary.type && ` (${summary.type})`}
                        </span>
                      ))}
                    </span>
                  )}
                </p>

                {/* The citizen's words on their own line, in their own direction: inline in an
                    Arabic sentence an Italian quote broke across the label. */}
                {showEvidence(proposal) && (
                  <figure className="mt-1.5 border-s-2 border-line-strong ps-2.5 text-sm text-ink-2">
                    <figcaption className="text-ink-3">{m.conversation.because}</figcaption>
                    <blockquote dir="auto" className="break-words italic">
                      {proposal.evidence}
                    </blockquote>
                  </figure>
                )}
              </div>
              <div className="-me-2 -mt-1.5 flex shrink-0 gap-1">
                {/* All alike at rest: a 32 px ghost circle in a 44 px target, the ring only for
                    the keyboard (design audit C14: the first one looked pressed). */}
                <button
                  type="button"
                  aria-pressed={isDropped}
                  onClick={() =>
                    setDropped((current) =>
                      isDropped
                        ? current.filter((id) => id !== proposal.id)
                        : [...current, proposal.id],
                    )
                  }
                  disabled={busy}
                  aria-label={`${m.conversation.drop}: ${proposal.questionText}`}
                  className="group grid size-11 place-items-center rounded-full outline-none disabled:opacity-45"
                >
                  <span className="grid size-8 place-items-center rounded-full text-ink-3 transition-[background-color,color,transform] duration-150 ease-(--ease-out) group-hover:bg-sunk group-hover:text-ink group-focus-visible:ring-2 group-focus-visible:ring-stamp group-active:scale-[0.92] group-aria-pressed:bg-sunk group-aria-pressed:text-ink">
                    <X className="size-4" aria-hidden />
                  </span>
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      <Button
        type="button"
        size="lg"
        className="ticket-btn mt-3 min-h-14 w-full rounded-(--radius-touch) text-[1.0625rem]"
        loading={busy}
        onClick={() =>
          onConfirm(
            kept.map((p) => p.id),
            droppedIds,
          )
        }
      >
        <Check className="size-4" aria-hidden />
        {kept.length === 0 ? m.common.continue : m.conversation.confirmAll}
      </Button>
    </section>
  );
}

const ACCOUNT_DETAIL = /^account_(bank|type)_(\d+)$/;

/**
 * Bank and type of each account told in the story sit under the number of accounts, one short
 * line per account instead of two cards' worth of questions: at 320 px the key stays in reach.
 */
function foldAccounts(proposals: Proposal[]) {
  const count = proposals.find((p) => p.questionId === "accounts_count");
  const folded = count ? proposals.filter((p) => ACCOUNT_DETAIL.test(p.questionId)) : [];
  return {
    lines: proposals.filter((p) => !folded.includes(p)),
    details: new Map(count && folded.length ? [[count.id, folded]] : []),
  };
}

function accountSummaries(details: Proposal[], m: Widen<CitizenMessages>) {
  const byIndex = new Map<string, { bank?: string; type?: string }>();
  for (const p of details) {
    const [, field, index] = ACCOUNT_DETAIL.exec(p.questionId)!;
    const entry = byIndex.get(index!) ?? {};
    // The type in two words: the long option label is for the question, not for a recap.
    entry[field as "bank" | "type"] =
      field !== "type"
        ? p.display
        : p.value === "deposit" || p.value === "investment"
          ? m.conversation.accountTypes[p.value]
          : p.value === "other"
            ? m.conversation.accountTypes.unknown
            : p.display;
    byIndex.set(index!, entry);
  }
  return [...byIndex.entries()]
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([key, { bank, type }]) => ({
      key,
      bank: bank ?? type ?? "",
      type: bank ? type : undefined,
    }));
}
