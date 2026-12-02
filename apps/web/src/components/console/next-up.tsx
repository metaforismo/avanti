"use client";

import { ArrowRight, Clock } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Route } from "next";
import type { CaseDossier, CaseListResponse } from "@avanti/contracts";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { apiFetch, ApiRequestError } from "@/lib/api";
import { PRACTICE_SHORT } from "@/lib/console/labels";
import {
  nextUpPath,
  nextUpReason,
  pickNextUp,
  ticketNumber,
  waitLong,
  type NextUp,
} from "@/lib/console/next-up";
import { useOperator } from "@/lib/console/operator-context";
import { moveInCachedList } from "@/lib/console/queue-params";
import { updateCached, useResource } from "@/lib/console/use-resource";
import { cn } from "@/lib/cn";
import { isTyping } from "./shortcuts-dialog";

/**
 * «Avanti!»: the next number, called as the desk calls it. A ticket above the queue with the case
 * that should be opened now and why; «Avanti» (⌘↵) takes it and opens it. The case is the one the
 * order in `pickNextUp` gives, and the sentence on the ticket is that order's reason.
 *
 * Taking it is the dossier's «Assegna a me»: assigned to whoever pressed, review started, with the
 * version read here. If a colleague took it first the API refuses it (409) and the ticket moves
 * on to the next number, saying so: nobody gets a case they did not see.
 */
export function NextUpStrip({
  submittedTotal,
  officeId,
}: {
  /** All the submitted cases, assigned or not, when the queue knows it (no filters): it tells
   *  an empty desk from one where everything is already taken. */
  submittedTotal: number | null;
  /** The office the queue shows, "" for every office: the next number comes from there. */
  officeId: string;
}) {
  const operator = useOperator();
  const router = useRouter();
  const list = useResource<CaseListResponse>(nextUpPath(officeId));
  const { reload } = list;
  // The case a colleague was quicker on, and the list it was read from: until the queue is read
  // again it is not offered, then it comes back only if it is still waiting (it just changed).
  const [lost, setLost] = useState<{ id: string; name: string; seen: unknown } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // An account that may not take cases (a 403): the ticket still opens the case.
  const [openOnly, setOpenOnly] = useState(false);
  const button = useRef<HTMLButtonElement>(null);

  // Fresh like the queue under it.
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") reload();
    }, 30_000);
    return () => window.clearInterval(id);
  }, [reload]);

  const stale = lost !== null && lost.seen === list.data;
  const skip = stale ? new Set([lost.id]) : NONE;
  const next = list.data ? pickNextUp(list.data.items, skip) : null;
  const note = openOnly
    ? "Con il tuo account non puoi prendere in carico pratiche: puoi aprirla e guardarla."
    : (error ??
      (lost === null
        ? null
        : !stale && next?.item.id === lost.id
          ? `${lost.name} è appena cambiata: ricontrolla e premi di nuovo.`
          : `${lost.name} non è più in coda: ecco il prossimo numero.`));

  async function take(current: NextUp) {
    if (pending) return;
    const { item } = current;
    const href = `/console/pratiche/${item.id}` as Route;
    if (openOnly) return router.push(href);
    setPending(true);
    setError(null);
    setLost(null);
    try {
      await apiFetch<CaseDossier>(`/api/cases/${encodeURIComponent(item.id)}`, {
        method: "PATCH",
        body: { status: "in_review", assigneeId: operator.id, expectedUpdatedAt: item.updatedAt },
      });
      // Out of «Da revisionare» in every cached list, so going back never shows it on top.
      updateCached<CaseListResponse>("/api/cases?", (data, path) =>
        path.includes("erasure=")
          ? null
          : moveInCachedList(data, item.id, "submitted", "in_review"),
      );
      // Stays pending: the dossier replaces the queue.
      router.push(href);
    } catch (err) {
      setPending(false);
      if (err instanceof ApiRequestError && (err.status === 409 || err.status === 404)) {
        // Someone was quicker, or the case changed or went: read the queue again and call the
        // next number. This one is not offered again until the queue is read afresh.
        setLost({ id: item.id, name: item.citizenName ?? item.reference, seen: list.data });
        reload();
        button.current?.focus();
        return;
      }
      if (err instanceof ApiRequestError && err.status === 403) {
        setOpenOnly(true);
        return;
      }
      // A session that ended has its own notice from the console shell.
      if (err instanceof ApiRequestError && err.status === 401) return;
      setError(
        err instanceof ApiRequestError ? err.message : "Non è stato possibile prenderla. Riprova.",
      );
    }
  }

  // ⌘↵ / Ctrl+↵ anywhere on the queue, unless the operator is typing or a dialog is open.
  const takeRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    takeRef.current = () => next && void take(next);
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || event.repeat) return;
      if (isTyping(event.target)) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) return;
      event.preventDefault();
      takeRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <section aria-labelledby="next-up-title" className="mt-5">
      <h2 id="next-up-title" className="sr-only">
        Prossimo numero
      </h2>
      {list.status === "loading" ? (
        // Same height as the ticket: nothing below moves when it arrives.
        <div aria-hidden className="ticket-edge rounded-md">
          <div className="flex h-16 items-center gap-4 rounded-md px-6">
            <Skeleton className="h-7 w-16" />
            <div className="grid flex-1 gap-2">
              <Skeleton className="h-4 w-48" />
              <Skeleton className="h-3 w-72 max-w-full" />
            </div>
            <Skeleton className="h-10 w-12 sm:w-32" />
          </div>
        </div>
      ) : list.status === "error" && !list.data ? (
        <div className="ticket-edge rounded-md" data-empty>
          <div className="flex h-16 items-center gap-3 rounded-md px-6 text-sm text-ink-3">
            <p className="min-w-0 flex-1">Prossimo numero non disponibile.</p>
            <Button variant="ghost" size="sm" onClick={reload}>
              Riprova
            </Button>
          </div>
        </div>
      ) : next ? (
        <Ticket
          next={next}
          pending={pending}
          openOnly={openOnly}
          buttonRef={button}
          onTake={take}
        />
      ) : (
        <div className="ticket-edge rounded-md" data-empty>
          <p className="flex h-16 items-center rounded-md px-6 text-sm text-ink-3">
            {submittedTotal === null
              ? "Nessuna pratica da revisionare senza assegnatario."
              : submittedTotal > 0
                ? "Le pratiche da revisionare sono già tutte in carico."
                : "Nessuno in coda. Il prossimo numero arriva qui."}
          </p>
        </div>
      )}
      <p role="status" className={cn("text-sm text-ink-2", note && "console-arrive mt-2")}>
        {note}
      </p>
    </section>
  );
}

const NONE: ReadonlySet<string> = new Set();

function Ticket({
  next,
  pending,
  openOnly,
  buttonRef,
  onTake,
}: {
  next: NextUp;
  pending: boolean;
  openOnly: boolean;
  buttonRef: React.Ref<HTMLButtonElement>;
  onTake: (next: NextUp) => void;
}) {
  const { item, reason } = next;
  const number = ticketNumber(item);
  const name = item.citizenName ?? "Cittadino senza nome";
  const why = nextUpReason(next);
  const label = openOnly ? "Apri" : "Avanti";
  return (
    // Keyed by case: a new number arrives once with the console's 4px rise, never on a refresh.
    <div key={item.id} className="ticket-edge console-arrive rounded-md">
      <div className="flex min-h-16 items-center rounded-md">
        {/* The stub: the number as the desk calls it, then the perforation. */}
        <div className="flex shrink-0 flex-col justify-center self-stretch border-e border-dashed border-line-strong ps-5 pe-3 sm:ps-6 sm:pe-5">
          <span className="text-[0.8125rem] leading-4 text-ink-3 max-sm:sr-only">Prossimo</span>
          <span
            className="font-mono text-xl leading-7 font-semibold tracking-tight text-ink sm:text-2xl"
            translate="no"
            aria-label={`Numero ${number.letter} ${number.digits}`}
          >
            {number.letter && <span className="me-1.5">{number.letter}</span>}
            {number.digits}
          </span>
        </div>
        <div className="grid min-w-0 flex-1 gap-0.5 px-3 py-2.5 sm:px-5">
          <p className="flex min-w-0 items-baseline gap-2">
            <span
              dir="auto"
              className="truncate text-[0.9375rem] leading-5 font-semibold"
              title={name}
            >
              {name}
            </span>
            <span className="shrink-0 font-mono text-xs text-ink-3 max-md:hidden" translate="no">
              {item.reference}
            </span>
          </p>
          <p className="flex min-w-0 items-center gap-x-2 text-[0.8125rem] leading-[1.125rem] text-ink-3">
            <span
              className={cn(
                "inline-flex min-w-0 items-center gap-1 font-medium sm:shrink-0",
                reason === "overdue" ? "text-warn" : "text-ink-2",
              )}
            >
              {reason === "overdue" && <Clock className="size-3.5 shrink-0" aria-hidden />}
              <span className="truncate first-letter:uppercase">{why}</span>
            </span>
            <span className="truncate max-sm:hidden">
              <span aria-hidden>· </span>
              {[
                item.practice ? PRACTICE_SHORT[item.practice.id] : "Da capire",
                `${item.progress.documentsDone}/${item.progress.documentsRequired} documenti`,
                reason !== "overdue" && item.waiting ? waitLong(item.waiting.days) : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </p>
        </div>
        <div className="shrink-0 pe-5 sm:pe-6">
          <Button
            ref={buttonRef}
            loading={pending}
            onClick={() => onTake(next)}
            aria-keyshortcuts="Meta+Enter Control+Enter"
            aria-label={
              openOnly
                ? `Apri la pratica di ${name}`
                : `Avanti: prendi in carico e apri la pratica di ${name}`
            }
            className="ticket-cut max-sm:size-12 max-sm:px-0 sm:px-5"
          >
            <span className="max-sm:sr-only">{label}</span>
            <ArrowRight className="rtl-flip size-4 max-sm:size-5" aria-hidden />
            <span
              aria-hidden
              className="ms-1 hidden h-5 place-items-center rounded-xs bg-current/15 px-1.5 font-mono text-[0.6875rem] leading-none lg:grid"
            >
              ⌘↵
            </span>
          </Button>
        </div>
      </div>
    </div>
  );
}
