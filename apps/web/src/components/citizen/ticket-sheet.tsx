"use client";

import { Check } from "lucide-react";
import type { CitizenCase } from "@avanti/contracts";
import { citizenDate } from "@/lib/citizen/dates";
import {
  documentsProgress,
  format,
  type CitizenMessages,
  type Widen,
} from "@/lib/citizen/messages-core";
import { ticketSteps, type TicketStep } from "@/lib/citizen/ticket";
import { documentCountsOf } from "@/lib/citizen/view";
import { cn } from "@/lib/cn";
import { Bidi } from "./bidi";
import { SaveLinkActions } from "./save-link";
import { Sheet } from "./sheet";
import { CitizenTicket } from "./ticket";

type M = Widen<CitizenMessages>;

/**
 * The whole ticket, opened from the stub in the header: the pass itself, the four steps as they
 * stand, and how long the personal link works, with the way to keep it. One sheet, not a page:
 * the step on screen stays the citizen's one task.
 */
export function TicketSheet({
  open,
  onOpenChange,
  data,
  m,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  data: CitizenCase;
  m: M;
}) {
  const steps = ticketSteps(data);
  const counts = documentCountsOf(data);
  const detail = (step: TicketStep) =>
    step.key === "need" && data.practice ? (
      <Bidi text={data.practice.name} />
    ) : step.key === "documents" && step.state !== "todo" && counts.required > 0 ? (
      documentsProgress(data.language, counts, m)
    ) : null;

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={m.ticket.title}
      closeLabel={m.common.close}
    >
      <div className="grid gap-6">
        <CitizenTicket data={data} m={m} />

        <section aria-labelledby="ticket-steps">
          <h3 id="ticket-steps" className="text-[0.8125rem] font-medium text-ink-3">
            {m.ticket.steps}
          </h3>
          <ol className="mt-1 divide-y divide-line">
            {steps.map((step) => {
              const shown = detail(step);
              return (
                <li key={step.key} className="flex min-h-14 items-center gap-3 py-2">
                  <StepMark state={step.state} />
                  <span className="min-w-0 flex-1">
                    <span
                      className={cn(
                        "block font-semibold",
                        step.state === "todo" && "font-normal text-ink-2",
                      )}
                    >
                      {m.steps[step.key]}
                    </span>
                    {shown && <span className="block text-sm text-ink-3">{shown}</span>}
                  </span>
                  <span
                    className={cn(
                      "shrink-0 text-sm",
                      step.state === "done"
                        ? "text-ok"
                        : step.state === "current"
                          ? "font-semibold text-stamp"
                          : "text-ink-3",
                    )}
                  >
                    {step.state === "done"
                      ? m.ticket.done
                      : step.state === "current"
                        ? m.ticket.now
                        : m.ticket.todo}
                  </span>
                </li>
              );
            })}
          </ol>
        </section>

        <section className="grid gap-3 border-t border-line pt-5">
          <p className="text-ink-2">
            {format(m.status.expires, { date: citizenDate(data.language, data.expiresAt) })}.{" "}
            {m.done.save}
          </p>
          <SaveLinkActions m={m} title={data.reference} />
        </section>
      </div>
    </Sheet>
  );
}

/** Done: the ok disc with a tick. Now: a stamp ring. To come: a dashed ring, like a box to tick. */
function StepMark({ state }: { state: TicketStep["state"] }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-6 shrink-0 place-items-center rounded-full",
        state === "done" && "bg-ok text-white",
        state === "current" && "ring-2 ring-stamp ring-inset",
        state === "todo" && "border-[1.5px] border-dashed border-line-strong",
      )}
    >
      {state === "done" ? (
        <Check className="size-3.5" strokeWidth={3} />
      ) : state === "current" ? (
        <span className="size-2 rounded-full bg-stamp" />
      ) : null}
    </span>
  );
}
