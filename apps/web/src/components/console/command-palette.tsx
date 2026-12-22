"use client";

import {
  CornerDownLeft,
  FileText,
  Filter,
  History,
  Inbox,
  Keyboard,
  Plus,
  Search,
  type LucideIcon,
} from "lucide-react";
import { Dialog as Primitive } from "radix-ui";
import { useRouter } from "next/navigation";
import { useEffect, useId, useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";
import type { Route } from "next";
import type { CaseListResponse, PracticeId } from "@avanti/contracts";
import { Spinner } from "@/components/ui/spinner";
import { Kbd } from "@/components/ui/kbd";
import { useReturnFocus } from "@/components/ui/return-focus";
import { apiFetch } from "@/lib/api";
import { CASE_STATUS, caseStatusLabel, PRACTICE_SHORT, type Tone } from "@/lib/console/labels";
import { Pill } from "@/components/ui/pill";
import { nextUpPath, waitLong } from "@/lib/console/next-up";
import { readOfficePreference } from "@/lib/console/office-preference";
import { QUEUE_SEARCH_MAX, queueApiPath, readQueueParams } from "@/lib/console/queue-params";
import { useRecentCases } from "@/lib/console/recent-cases";
import { peekResource } from "@/lib/console/use-resource";
import { cn } from "@/lib/cn";

/** Opens the palette from a button: the open state lives here, not in the console shell. */
export type PaletteHandle = { open: () => void };

/** The submitted tab as the queue shows it by default: its cached copy feeds «Da revisionare». */
const reviewPath = (office: string) =>
  queueApiPath({ ...readQueueParams(new URLSearchParams()), office });
const TO_REVIEW = 5;

export type PaletteLink = { href: Route; label: string; icon: LucideIcon };

type Item = {
  id: string;
  group: string;
  label: string;
  detail?: string;
  /** A case's status, shown at the end of the row. */
  status?: { label: string; tone: Tone };
  icon: LucideIcon;
  run: () => void;
};

/**
 * Jump to a case by name or code, or to any page, without the mouse: ⌘K / Ctrl+K anywhere in
 * the console. A combobox over a listbox, so screen readers follow the highlighted result.
 */
export function CommandPalette({
  ref,
  pages,
  onNewCase,
  onShortcuts,
  operatorId,
}: {
  ref: Ref<PaletteHandle>;
  operatorId: string;
  pages: PaletteLink[];
  onNewCase: () => void;
  onShortcuts: () => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const focus = useReturnFocus();
  // The first cases waiting, from what the queue last showed: no request just to open.
  const [toReview, setToReview] = useState<CaseListResponse["items"]>([]);
  const show = () => {
    focus.remember();
    const office = readOfficePreference(operatorId) ?? "";
    const cached =
      peekResource<CaseListResponse>(reviewPath(office)) ??
      peekResource<CaseListResponse>(nextUpPath(office));
    setToReview((cached?.items ?? []).filter((c) => c.status === "submitted").slice(0, TO_REVIEW));
    setOpen(true);
  };
  const showRef = useRef(show);
  useEffect(() => {
    showRef.current = show;
  });
  useImperativeHandle(ref, () => ({ open: () => showRef.current() }), []);
  // ⌘K / Ctrl+K opens the search from anywhere in the console. It only opens: closing goes
  // through the palette (Esc), which also clears its query.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "k" || !(event.metaKey || event.ctrlKey)) return;
      event.preventDefault();
      showRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const recent = useRecentCases(operatorId);
  const [query, setQuery] = useState("");
  const [cases, setCases] = useState<CaseListResponse["items"] | null>(null);
  const [searching, setSearching] = useState(false);
  // An unreachable server is not "no results": the operator would conclude the case is gone.
  const [failed, setFailed] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const term = query.trim();

  // One request per pause in typing; only the latest answer counts.
  useEffect(() => {
    if (term.length < 2) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setSearching(true);
      apiFetch<CaseListResponse>(
        `/api/cases?q=${encodeURIComponent(term.slice(0, QUEUE_SEARCH_MAX))}&limit=6`,
      )
        .then((page) => {
          if (cancelled) return;
          setFailed(false);
          setCases(page.items);
        })
        .catch(() => {
          if (cancelled) return;
          setFailed(true);
          setCases([]);
        })
        .finally(() => !cancelled && setSearching(false));
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      // An abandoned search (shorter query, palette closed) must not leave the spinner on.
      setSearching(false);
    };
  }, [term]);

  const close = () => {
    setOpen(false);
    setQuery("");
    setCases(null);
    setFailed(false);
    setActive(0);
  };
  const go = (href: Route) => {
    close();
    router.push(href);
  };

  const items = useMemo<Item[]>(() => {
    const lower = term.toLowerCase();
    const list: Item[] = [];
    if (!term)
      for (const c of toReview)
        list.push({
          id: `review:${c.id}`,
          group: "Da revisionare",
          label: c.citizenName ?? "Cittadino senza nome",
          detail: [c.reference, c.waiting ? waitLong(c.waiting.days) : null]
            .filter(Boolean)
            .join(" · "),
          icon: Inbox,
          run: () => go(`/console/pratiche/${c.id}` as Route),
        });
    if (term.length >= 2)
      for (const c of cases ?? [])
        list.push({
          id: `case:${c.id}`,
          group: "Pratiche",
          label: c.citizenName ?? "Cittadino senza nome",
          detail: [c.reference, c.practice ? PRACTICE_SHORT[c.practice.id] : null]
            .filter(Boolean)
            .join(" · "),
          status: { ...CASE_STATUS[c.status], label: caseStatusLabel(c.status) },
          icon: FileText,
          run: () => go(`/console/pratiche/${c.id}` as Route),
        });
    // «isee» finds the practice too: the queue filtered on it, not only names that contain it.
    if (term.length >= 2)
      for (const [id, name] of Object.entries(PRACTICE_SHORT) as [PracticeId, string][])
        if (name.toLowerCase().includes(lower))
          list.push({
            id: `practice:${id}`,
            group: "Filtra la coda",
            label: `Pratiche ${name}`,
            detail: "Da revisionare",
            icon: Filter,
            run: () => go(`/console?pratica=${id}` as Route),
          });
    if (!term)
      for (const c of recent.filter((r) => !toReview.some((t) => t.id === r.id)))
        list.push({
          id: `recent:${c.id}`,
          group: "Aperte di recente",
          label: c.name ?? "Cittadino senza nome",
          detail: [c.reference, c.practice].filter(Boolean).join(" · "),
          icon: History,
          run: () => go(`/console/pratiche/${c.id}` as Route),
        });
    if (!term || "nuova pratica".includes(lower))
      list.push({
        id: "action:new",
        group: "Azioni",
        label: "Nuova pratica",
        detail: "Crea un link per un cittadino allo sportello",
        icon: Plus,
        run: () => {
          close();
          onNewCase();
        },
      });
    if (!term || "scorciatoie da tastiera".includes(lower))
      list.push({
        id: "action:shortcuts",
        group: "Azioni",
        label: "Scorciatoie da tastiera",
        detail: "Premi ? da qualsiasi pagina",
        icon: Keyboard,
        run: () => {
          close();
          onShortcuts();
        },
      });
    for (const page of pages)
      if (!term || page.label.toLowerCase().includes(lower))
        list.push({
          id: `page:${page.href}`,
          group: "Vai a",
          label: page.label,
          icon: page.icon,
          run: () => go(page.href),
        });
    return list;
    // `go` and `close` only close over stable setters and the router.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [term, cases, recent, pages, toReview]);

  const current = Math.min(active, Math.max(0, items.length - 1));
  useEffect(() => {
    listRef.current
      ?.querySelector(`[data-index="${current}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [current]);

  let lastGroup = "";
  return (
    // Not modal for Radix: a modal dialog hides every other node from assistive technology and
    // locks the page's scroll, which restyled and laid out the whole console on each ⌘K (P7,
    // ~90 ms at CPU 4×). The veil below stops the pointer, Tab stays in the field (the results
    // are reached with the arrows) and aria-modal tells screen readers the rest is out of play.
    <Primitive.Root open={open} onOpenChange={(next) => (next ? show() : close())} modal={false}>
      <Primitive.Portal>
        {/* No entrance: ⌘K is pressed dozens of times a day and must feel instant. A light veil:
            the console behind stays legible, the palette is not a new page. */}
        {open && <div aria-hidden className="fixed inset-0 z-50 bg-scrim/60" />}
        <Primitive.Content
          aria-describedby={undefined}
          aria-modal
          onOpenAutoFocus={focus.onOpenAutoFocus}
          onCloseAutoFocus={focus.onCloseAutoFocus}
          className="fixed inset-x-3 top-[12dvh] z-50 mx-auto flex max-h-[76dvh] max-w-xl flex-col overflow-hidden rounded-lg border border-line bg-surface shadow-float outline-none"
        >
          <Primitive.Title className="sr-only">Cerca nella console</Primitive.Title>
          <div className="flex shrink-0 items-center gap-3 border-b border-line px-4">
            {/* One slot for both icons: the field never shifts while a search runs. */}
            <span className="grid size-5 shrink-0 place-items-center text-ink-3">
              {searching ? (
                <Spinner className="size-4.5" />
              ) : (
                <Search className="size-4.5" aria-hidden />
              )}
            </span>
            <input
              autoFocus
              role="combobox"
              aria-expanded
              aria-controls={listId}
              aria-activedescendant={items[current] ? `${listId}-${current}` : undefined}
              aria-label="Cerca pratiche e pagine"
              value={query}
              placeholder="Cerca una pratica per nome o codice, o una pagina…"
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
                if (e.target.value.trim().length < 2) {
                  setCases(null);
                  setFailed(false);
                }
              }}
              onKeyDown={(e) => {
                // The field is the palette's only stop: the results move with the arrows.
                if (e.key === "Tab") e.preventDefault();
                else if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setActive((i) => Math.min(i + 1, items.length - 1));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setActive((i) => Math.max(i - 1, 0));
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  items[current]?.run();
                }
              }}
              className="h-13 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-ink-3"
            />
            <Kbd className="hidden sm:inline-grid">Esc</Kbd>
          </div>
          <ul
            id={listId}
            ref={listRef}
            role="listbox"
            aria-label="Risultati"
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5"
          >
            {failed && !searching && (
              <li role="presentation" className="px-3 pt-3 pb-1 text-sm text-danger">
                <span role="alert">
                  Ricerca delle pratiche non riuscita. Controlla la connessione e riprova.
                </span>
              </li>
            )}
            {items.length === 0 && !failed && (
              <li role="presentation" className="px-3 py-8 text-center text-ink-3">
                {searching ? "Cerco…" : "Nessun risultato. Prova con il cognome o il codice AV-…"}
              </li>
            )}
            {items.map((item, index) => {
              const heading = item.group !== lastGroup ? item.group : null;
              lastGroup = item.group;
              const Icon = item.icon;
              return (
                <li key={item.id} role="presentation">
                  {heading && (
                    <p
                      role="presentation"
                      className="px-2.5 pt-2.5 pb-1 text-[0.8125rem] font-medium text-ink-3"
                    >
                      {heading}
                    </p>
                  )}
                  <div
                    id={`${listId}-${index}`}
                    role="option"
                    aria-selected={index === current}
                    data-index={index}
                    onMouseMove={() => setActive(index)}
                    onClick={item.run}
                    // Highlight without motion: arrows are pressed in quick runs.
                    className={cn(
                      "flex min-h-10 cursor-pointer items-center gap-3 rounded-md px-2.5 py-1.5",
                      index === current && "bg-sunk",
                    )}
                  >
                    <Icon
                      className={cn(
                        "size-4 shrink-0",
                        index === current ? "text-ink" : "text-ink-3",
                      )}
                      aria-hidden
                    />
                    <span className="flex min-w-0 flex-1 items-baseline gap-2">
                      <span className="truncate text-body-sm font-medium">{item.label}</span>
                      {item.detail && (
                        <span className="min-w-0 flex-1 truncate text-sm text-ink-3">
                          {item.detail}
                        </span>
                      )}
                    </span>
                    {item.status && (
                      <Pill tone={item.status.tone} className="shrink-0">
                        {item.status.label}
                      </Pill>
                    )}
                    <CornerDownLeft
                      className={cn(
                        "rtl-flip size-3.5 shrink-0 text-ink-3",
                        index !== current && "invisible",
                      )}
                      aria-hidden
                    />
                  </div>
                </li>
              );
            })}
          </ul>
          <div
            aria-hidden
            className="hidden shrink-0 items-center gap-4 border-t border-line bg-paper px-4 py-2 text-[0.8125rem] text-ink-3 sm:flex"
          >
            <span className="flex items-center gap-1.5">
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd>
              per muoverti
            </span>
            <span className="flex items-center gap-1.5">
              <Kbd>↵</Kbd>
              per aprire
            </span>
          </div>
        </Primitive.Content>
      </Primitive.Portal>
    </Primitive.Root>
  );
}
