"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { CitizenCase } from "@avanti/contracts";
import { CHEVRON_PATH } from "@/components/brand/mark";
import { format, plural, type CitizenMessages, type Widen } from "@/lib/citizen/messages-core";
import { ticketDocuments, ticketNumber } from "@/lib/citizen/ticket";
import { cn } from "@/lib/cn";
import { Bidi } from "./bidi";

type M = Widen<CitizenMessages>;

/*
 * The citizen's ticket, like a pass in a phone's wallet: taken at «Inizia», kept in the header
 * for the whole practice, handed over at the end with the stamp «Consegnata». The shape is the
 * mark's (components/brand/ticket.css), cut, never painted.
 */

const STUB_ID = "ticket-stub";

/**
 * Where the stub was when «Invia» was pressed, so the sent ticket can come from there. Kept for a
 * few seconds only: a ticket opened later (a reload, another day) simply lies on the page.
 */
let handoff: { rect: DOMRect | null; at: number } | null = null;

export function holdTicketOrigin() {
  const visual = document.getElementById(STUB_ID)?.querySelector("[data-ticket]");
  handoff = { rect: visual?.getBoundingClientRect() ?? null, at: performance.now() };
}

function peekTicketOrigin() {
  if (typeof window === "undefined") return null;
  return handoff && performance.now() - handoff.at < 20_000 ? handoff : null;
}

function takeTicketOrigin() {
  const taken = peekTicketOrigin();
  handoff = null;
  return taken;
}

/** «M 017»: the number the console's «Avanti!» calls, always left to right. */
function TicketNumber({ data, className }: { data: CitizenCase; className?: string }) {
  const { letter, digits } = ticketNumber(data);
  return (
    <span dir="ltr" translate="no" className={cn("tabular font-mono whitespace-nowrap", className)}>
      {letter && <span className="me-[0.35em]">{letter}</span>}
      {digits}
    </span>
  );
}

/**
 * The stub in the header: number and documents ready («2/7»). 28 px on screen, 44 px to the
 * finger. A tap opens the whole ticket.
 */
export function TicketStub({ data, m, onOpen }: { data: CitizenCase; m: M; onOpen: () => void }) {
  const { letter, digits } = ticketNumber(data);
  const docs = ticketDocuments(data);
  return (
    <button
      id={STUB_ID}
      type="button"
      onClick={onOpen}
      aria-haspopup="dialog"
      aria-label={[
        format(m.ticket.open, { number: `${letter} ${digits}`.trim() }),
        docs
          ? plural(data.language, docs.required, m.docs.progress, {
              done: docs.ready,
              total: docs.required,
            })
          : null,
      ]
        .filter(Boolean)
        .join(". ")}
      // The visible stub is 28 px; the button around it reaches 44 px without moving the row.
      className="group relative -my-2 flex min-h-11 shrink-0 items-center rounded-sm py-2 outline-offset-0"
    >
      <span
        data-ticket
        aria-hidden
        className="ticket flex h-7 items-center gap-2 rounded-xs bg-stamp ps-2.5 pe-2.5 text-on-stamp transition-transform duration-150 ease-(--ease-out) [--notch:4px] group-active:scale-[0.96]"
      >
        <TicketNumber data={data} className="text-[0.875rem] leading-none font-semibold" />
        {docs && (
          <span className="tabular border-s border-dashed border-on-stamp/45 ps-2 text-[0.8125rem] leading-none font-semibold">
            <bdi dir="ltr">
              {docs.ready}/{docs.required}
            </bdi>
          </span>
        )}
      </span>
    </button>
  );
}

/** How the stamp lands: pressed now (the practice was just sent), or already there. */
export type StampMode = "press" | "placed";

/**
 * The whole ticket: who it is for (the office), the code to read out at the desk, the practice.
 * Two halves cut by a perforation, each carrying half of the two notches. No shadow: it lies on
 * the paper like every card of the flow.
 */
export function CitizenTicket({
  data,
  m,
  stamp,
  arrive = false,
}: {
  data: CitizenCase;
  m: M;
  /** «Consegnata» on the ticket, for a practice the office has. */
  stamp?: StampMode;
  /** Comes from the header's stub when the practice was just sent (FLIP, transform only). */
  arrive?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Decided on the first render, from what «Invia» left behind: fly from the stub, enter, or lie
  // still (opened later, or with reduced motion: the stamp already on it).
  const [motion] = useState<"flip" | "enter" | "still">(() => {
    const from = arrive ? peekTicketOrigin() : null;
    if (!from || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return "still";
    return from.rect ? "flip" : "enter";
  });
  const flown = useRef(false);
  useLayoutEffect(() => {
    // Once: a second run (React's strict mode) must not play the flight again.
    if (flown.current) return;
    flown.current = true;
    const from = arrive ? takeTicketOrigin() : null;
    const element = ref.current;
    if (motion !== "flip" || !from?.rect || !element) return;
    // The page starts from its top after a step: measure where the ticket will rest.
    window.scrollTo({ top: 0 });
    const to = element.getBoundingClientRect();
    const scale = from.rect.width / to.width;
    const dx = from.rect.left + from.rect.width / 2 - (to.left + to.width / 2);
    const dy = from.rect.top + from.rect.height / 2 - (to.top + to.height / 2);
    const easing =
      getComputedStyle(document.documentElement).getPropertyValue("--ease-in-out").trim() ||
      "ease-in-out";
    element.animate(
      [
        { transform: `translate(${dx}px, ${dy}px) scale(${scale})` },
        { transform: "translate(0, 0) scale(1)" },
      ],
      { duration: 420, easing },
    );
  }, [arrive, motion]);

  const office = [data.organization.name, data.office?.name].filter(Boolean).join(" · ");
  const pressed = stamp === "press" && (motion === "flip" || motion === "enter");

  return (
    <div ref={ref} className={cn("relative grid text-on-stamp", motion === "enter" && "cz-ticket")}>
      {/* Top half: the office, the number and the code. */}
      <div className="ticket rounded-t-lg bg-stamp px-5 pt-4 pb-5 [--notch-y:100%] sm:px-6">
        <div className="flex items-start justify-between gap-3">
          <p className="min-w-0 text-[0.8125rem] leading-snug text-on-stamp/80">
            <bdi>{office}</bdi>
          </p>
          <TicketNumber
            data={data}
            className="shrink-0 text-[0.9375rem] leading-snug font-semibold"
          />
        </div>
        <dl className="mt-3">
          <dt className="text-[0.8125rem] text-on-stamp/80">{m.ticket.code}</dt>
          <dd
            // On one line at 320 px too: it is what the citizen reads out at the desk.
            className="tabular mt-1 font-mono text-[clamp(1.25rem,7.4vw,1.75rem)] leading-none font-semibold tracking-[0.02em] whitespace-nowrap rtl:text-right"
            dir="ltr"
            translate="no"
          >
            {data.reference}
          </dd>
        </dl>
      </div>
      {/* Bottom half: the practice; the perforation runs between the two notches. */}
      <div className="ticket relative flex min-h-16 items-center gap-4 rounded-b-lg bg-stamp px-5 py-4 [--notch-y:0%] before:absolute before:inset-x-4 before:top-0 before:border-t-2 before:border-dashed before:border-on-stamp/35 sm:px-6">
        <p className="min-w-0 flex-1 font-semibold">
          <Bidi text={data.practice?.name ?? m.steps.need} />
        </p>
        {stamp ? (
          <TicketStamp pressed={pressed} delay={motion === "flip" ? 460 : 780}>
            {m.ticket.stamp}
          </TicketStamp>
        ) : (
          <svg viewBox="11 9 9.5 14" aria-hidden className="rtl-flip h-7 w-5 shrink-0">
            <path
              d={CHEVRON_PATH}
              fill="none"
              stroke="var(--marker)"
              strokeWidth="2.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}
      </div>
    </div>
  );
}

/**
 * The rubber stamp, in the highlighter's yellow on the stamp blue (6.6:1): pressed once when the
 * practice is sent, already there when the page is opened later. The page says it in words too.
 */
function TicketStamp({
  children,
  pressed,
  delay,
}: {
  children: ReactNode;
  pressed: boolean;
  /** After the ticket has landed: its flight is 420 ms, its entrance 780. */
  delay: number;
}) {
  return (
    <span
      aria-hidden
      style={pressed ? { animationDelay: `${delay}ms` } : undefined}
      className={cn(
        "-my-1 inline-flex shrink-0 -rotate-[8deg] items-center rounded-sm border-[2.5px] border-marker px-2.5 py-1 font-display text-[0.9375rem] leading-none font-bold tracking-[0.08em] text-marker uppercase",
        pressed && "cz-stamp",
      )}
    >
      {children}
    </span>
  );
}
