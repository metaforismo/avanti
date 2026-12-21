"use client";

import {
  CheckCheck,
  Clock,
  Inbox,
  MessageCircleQuestion,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import type { Route } from "next";
import type {
  AssignCasesResponse,
  CaseListItem,
  CaseListResponse,
  CaseStatus,
} from "@avanti/contracts";
import { ASSIGN_CASES_MAX, PRACTICE_IDS } from "@avanti/contracts/constants";
import { FirstSteps } from "@/components/console/first-steps";
import { NextUpStrip } from "@/components/console/next-up";
import { casesLabel, QueueAssign } from "@/components/console/queue-assign";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Select } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { erasureDeadline, formatDeadline } from "@/lib/console/erasure-deadline";
import { PageContainer, PageHeader } from "@/components/ui/page-header";
import { Tooltip } from "@/components/ui/tooltip";
import { Skeleton } from "@/components/ui/skeleton";
import { apiFetch } from "@/lib/api";
import {
  CASE_STATUS,
  LANGUAGE_IT,
  PRACTICE_SHORT,
  STATUS_ORDER,
  timeAgo,
  type Tone,
} from "@/lib/console/labels";
import { queueIsIdle } from "@/lib/console/first-steps";
import { useMediaQuery } from "@/lib/console/use-media-query";
import { waitLong, waitShort } from "@/lib/console/next-up";
import { useOperator } from "@/lib/console/operator-context";
import {
  readOfficePreference,
  resolveOffice,
  saveOfficePreference,
} from "@/lib/console/office-preference";
import { rememberQueue } from "@/lib/console/recent-cases";
import {
  QUEUE_SEARCH_MAX,
  queueApiPath,
  readQueueParams,
  uniqueById,
} from "@/lib/console/queue-params";
import { useResource } from "@/lib/console/use-resource";
import { cn } from "@/lib/cn";

// Opened from the first steps only: its own chunk, as in the console shell.
const NewCaseDialog = dynamic(
  () => import("@/components/console/new-case-dialog").then((m) => m.NewCaseDialog),
  { ssr: false },
);

export default function QueuePage() {
  return (
    <Suspense>
      <Queue />
    </Suspense>
  );
}

function Queue() {
  const router = useRouter();
  const params = useSearchParams();
  const {
    status,
    practice,
    assignee,
    priority,
    longestWaiting,
    erasure,
    q: initialSearch,
    office: linkedOffice,
  } = readQueueParams(params);
  const operator = useOperator();
  const admin = operator.role === "admin";
  // The office: the link's, else this operator's last choice on this browser (P8). Read once on
  // arrival; from then on the address bar holds it like every other filter.
  const [preferredOffice, setPreferredOffice] = useState(() => readOfficePreference(operator.id));
  const rememberOffice = (value: string) => {
    saveOfficePreference(operator.id, value);
    setPreferredOffice(value);
  };
  const office = resolveOffice({
    linked: params.has("sportello") ? linkedOffice : null,
    preferred: preferredOffice,
    offices: operator.offices,
  });
  // Set by the dossier after a permanent deletion, which leaves nothing else to show.
  const deleted = params.get("eliminata");
  // Only a count: anything else typed into the URL is not ours to show.
  const erasedParam = params.get("famiglia");
  const familyErased = erasedParam && /^\d+$/.test(erasedParam) ? erasedParam : null;
  const [search, setSearch] = useState(initialSearch);
  const searchRef = useRef<HTMLInputElement>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  // "/" jumps to the search, as in most work tools, unless the operator is typing elsewhere.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
      event.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const [debouncedSearch, setDebouncedSearch] = useState(search.trim());
  // One request per pause in typing, not per keystroke.
  useEffect(() => {
    const id = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(id);
  }, [search]);
  const deferredSearch = debouncedSearch;

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (key === "sportello") rememberOffice(value);
    next.delete("eliminata");
    next.delete("famiglia");
    // Choosing a status tab leaves the erasure requests for the ordinary queue.
    if (key === "stato") next.delete("cancellazioni");
    if (value) next.set(key, value);
    else next.delete(key);
    router.replace(`/console?${next.toString()}` as Route, { scroll: false });
  };

  const query = useMemo(
    () =>
      queueApiPath({
        status,
        practice,
        assignee,
        priority,
        longestWaiting,
        erasure,
        q: deferredSearch,
        office,
      }),
    [status, practice, assignee, priority, deferredSearch, longestWaiting, erasure, office],
  );
  // A remembered office goes into the address bar, so «Prossima pratica» and a copied link
  // keep it. The list asked for it already: nothing is fetched again.
  useEffect(() => {
    if (office && !params.has("sportello")) {
      const next = new URLSearchParams(params);
      next.set("sportello", office);
      router.replace(`/console?${next.toString()}` as Route, { scroll: false });
    }
  }, [office, params, router]);

  const list = useResource<CaseListResponse>(query);
  const [extra, setExtra] = useState<{
    query: string;
    items: CaseListItem[];
    cursor: string | null;
  } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  // Owned here, not by the first steps: the panel may give way while the dialog is open.
  const [creatingTrial, setCreatingTrial] = useState(false);
  const [loadMoreFailed, setLoadMoreFailed] = useState(false);
  // Tied to the query: changing tab or filter drops a selection the admin can no longer see.
  const [selection, setSelection] = useState<{ query: string; ids: Set<string> }>({
    query: "",
    ids: new Set(),
  });
  const selectedIds = selection.query === query ? selection.ids : EMPTY;
  const [assigned, setAssigned] = useState<{ text: string; partial: boolean } | null>(null);
  // When the list on screen was last fetched: the queue refreshes itself every 30 seconds.
  const fetchedAt = list.data ? arrivedAt(list.data) : null;

  // Keep the queue fresh while an operator works on it.
  const { reload } = list;
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") reload();
    }, 30_000);
    return () => window.clearInterval(id);
  }, [reload]);

  // Waiting cases in the tab title: visible while the operator works in another tab.
  const waiting = list.data?.counts.submitted ?? 0;
  useEffect(() => {
    document.title =
      waiting > 0 ? `(${waiting}) Pratiche · Console Avanti` : "Pratiche · Console Avanti";
  }, [waiting]);

  useEffect(() => rememberQueue(params), [params]);

  const appended = extra?.query === query ? extra : null;
  const items = uniqueById([...(list.data?.items ?? []), ...(appended?.items ?? [])]);
  const nextCursor = appended ? appended.cursor : (list.data?.nextCursor ?? null);
  const counts = list.data?.counts;
  const filtered = Boolean(office || practice || assignee || priority || deferredSearch);
  const visibleById = new Map(items.map((item) => [item.id, item]));
  const selected = [...selectedIds].flatMap((id) => visibleById.get(id) ?? []);
  const selectable = items.slice(0, ASSIGN_CASES_MAX);
  const allSelected = selectable.length > 0 && selectable.every((item) => selectedIds.has(item.id));
  const overdue = list.data?.waitingOverdue ?? 0;
  const erasureRequests = list.data?.erasureRequests ?? 0;

  function toggle(id: string) {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else if (next.size < ASSIGN_CASES_MAX) next.add(id);
    setSelection({ query, ids: next });
  }

  function assignmentDone(response: AssignCasesResponse) {
    const by = (outcome: string) => response.results.filter((r) => r.outcome === outcome);
    const done = by("assigned").length + by("unchanged").length;
    const conflicts = by("conflict");
    const missing = by("not_found").length;
    const parts = [
      response.assignee
        ? `${casesLabel(done)} ${done === 1 ? "assegnata" : "assegnate"} a ${response.assignee.name}.`
        : `${casesLabel(done)} ${done === 1 ? "è" : "sono"} di nuovo senza assegnazione.`,
    ];
    if (conflicts.length)
      parts.push(
        `${casesLabel(conflicts.length)} ${conflicts.length === 1 ? "è cambiata" : "sono cambiate"} nel frattempo e non ${conflicts.length === 1 ? "è stata toccata" : "sono state toccate"}: ${conflicts.length === 1 ? "resta selezionata" : "restano selezionate"}, ricontrolla e riprova.`,
      );
    if (missing)
      parts.push(`${casesLabel(missing)} non ${missing === 1 ? "esiste" : "esistono"} più.`);
    setAssigned({ text: parts.join(" "), partial: conflicts.length + missing > 0 });
    setSelection({ query, ids: new Set(conflicts.map((r) => r.id)) });
    setExtra(null);
    void list.reload();
  }

  const emptyQueue = (
    <EmptyQueue
      status={status}
      filtered={filtered}
      search={deferredSearch}
      narrowed={Boolean(office || practice || assignee || priority)}
      elsewhere={Object.values(counts ?? {}).some((n) => n > 0)}
      onClearSearch={() => {
        setSearch("");
        setParam("q", "");
        searchRef.current?.focus();
      }}
      onClearFilters={() => {
        setSearch("");
        if (office) rememberOffice("");
        router.replace(
          (status === "submitted" ? "/console" : `/console?stato=${status}`) as Route,
          { scroll: false },
        );
      }}
    />
  );

  async function loadMore() {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    setLoadMoreFailed(false);
    try {
      const page = await apiFetch<CaseListResponse>(
        `${query}&cursor=${encodeURIComponent(nextCursor)}`,
      );
      setExtra({
        query,
        items: [...(appended?.items ?? []), ...page.items],
        cursor: page.nextCursor,
      });
    } catch {
      setLoadMoreFailed(true);
    } finally {
      setLoadingMore(false);
    }
  }

  const activeFilters = [office, practice, assignee, priority].filter(Boolean).length;
  const officeFilter = operator.offices.length > 1;
  const filterFields = (
    <>
      {officeFilter && (
        <Select
          value={office}
          onChange={(e) => setParam("sportello", e.target.value)}
          aria-label="Filtra per sportello"
          compact
        >
          <option value="">Tutti gli sportelli</option>
          {operator.offices.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </Select>
      )}
      <Select
        value={practice}
        onChange={(e) => setParam("pratica", e.target.value)}
        aria-label="Filtra per pratica"
        compact
      >
        <option value="">Tutte le pratiche</option>
        {PRACTICE_IDS.map((id) => (
          <option key={id} value={id}>
            {PRACTICE_SHORT[id]}
          </option>
        ))}
      </Select>
      <Select
        value={assignee}
        onChange={(e) => setParam("assegnatario", e.target.value)}
        aria-label="Filtra per operatore"
        compact
      >
        <option value="">Tutti gli operatori</option>
        <option value="me">Assegnate a me</option>
        <option value="none">Non assegnate</option>
      </Select>
      <Select
        value={priority}
        onChange={(e) => setParam("priorita", e.target.value)}
        aria-label="Filtra per priorità"
        compact
      >
        <option value="">Tutte le priorità</option>
        {(Object.keys(PRIORITY) as Priority[]).map((key) => (
          <option key={key} value={key}>
            {PRIORITY[key].filter}
          </option>
        ))}
      </Select>
    </>
  );
  // The finding goes under the title, where it is read first: in the submitted tab, the cases
  // nobody took for too long; elsewhere what the tab holds. Then when the list was fetched.
  // Its room is kept while the list loads (two lines on a phone, where it wraps): the tabs and
  // the table never move when the data lands (CLS was 0.23 on a phone).
  const lead = erasure ? null : !list.data ? (
    <span className="block max-sm:min-h-15" aria-hidden>
      <span className="inline-block h-3.5 w-[16.25rem] max-w-full animate-pulse rounded-xs bg-sunk align-middle" />
    </span>
  ) : (
    <span className="block max-sm:min-h-15">
      <span className="flex flex-wrap items-center gap-x-2">
        {status === "submitted" ? (
          <span className={cn("inline-flex items-start gap-1.5", overdue > 0 && "text-warn")}>
            {overdue > 0 && <Clock className="mt-0.5 size-4 shrink-0" aria-hidden />}
            {overdue > 0
              ? `${casesLabel(overdue)} non ${overdue === 1 ? "assegnata aspetta" : "assegnate aspettano"} da più di 2 giorni lavorativi.`
              : "Nessuna pratica aspetta da più di 2 giorni lavorativi."}
          </span>
        ) : (
          <span>{CASE_STATUS[status].hint}.</span>
        )}
        {fetchedAt && (
          <span className="tabular max-sm:w-full">
            Aggiornata alle{" "}
            <time dateTime={fetchedAt.toISOString()}>{clock.format(fetchedAt)}</time>
          </span>
        )}
      </span>
    </span>
  );
  // The fourth control of the filter row, not a segment at the end of the tabs: at 1280 px the
  // tabs and the segment did not fit on one line and «Chiuse» wrapped alone.
  const sortControl = status === "submitted" && (
    <Select
      value={longestWaiting ? "attesa" : ""}
      onChange={(e) => setParam("ordina", e.target.value)}
      aria-label="Ordina le pratiche inviate"
      compact
    >
      <option value="">Più recenti prima</option>
      <option value="attesa">Attesa più lunga prima</option>
    </Select>
  );
  const narrow = useMediaQuery("(max-width: 47.99rem)", false);

  return (
    <PageContainer width="wide" className={cn(selected.length > 0 && "pb-28")}>
      <PageHeader title="Pratiche" lead={lead} />

      {/* The live region stays mounted so the confirmation is announced when it appears. */}
      <div role="status">
        {assigned && (
          <Notice
            tone={assigned.partial ? "warn" : "ok"}
            role="none"
            className="console-arrive mt-4"
            onDismiss={() => setAssigned(null)}
            dismissLabel="Chiudi avviso"
          >
            {assigned.text}
          </Notice>
        )}
        {familyErased && (
          <Notice
            tone="ok"
            role="none"
            className="mt-4"
            onDismiss={() => setParam("famiglia", "")}
            dismissLabel="Chiudi avviso"
          >
            Famiglia cancellata: {familyErased}{" "}
            {familyErased === "1" ? "pratica eliminata" : "pratiche eliminate"} definitivamente.
          </Notice>
        )}
        {deleted && (
          <Notice
            tone="ok"
            role="none"
            className="mt-4"
            onDismiss={() => setParam("eliminata", "")}
            dismissLabel="Chiudi avviso"
          >
            Fascicolo <span className="font-mono">{deleted}</span> eliminato definitivamente.
          </Notice>
        )}
      </div>

      {erasure ? (
        <Notice
          tone="danger"
          role="none"
          className="mt-4"
          title="Richieste di cancellazione aperte"
          action={
            <Button variant="secondary" onClick={() => setParam("cancellazioni", "")}>
              Torna alle pratiche
            </Button>
          }
        >
          In ogni stato, dalla scadenza più vicina. La risposta al cittadino va data entro un mese
          dalla richiesta: cancella la pratica o, se va conservata, spiegagli perché.
        </Notice>
      ) : (
        erasureRequests > 0 && (
          <Notice
            tone="danger"
            role="none"
            className="mt-4"
            title={
              erasureRequests === 1
                ? "Un cittadino chiede la cancellazione dei suoi dati"
                : `${erasureRequests} cittadini chiedono la cancellazione dei loro dati`
            }
            action={
              <Button variant="secondary" onClick={() => setParam("cancellazioni", "1")}>
                Vedi le richieste
              </Button>
            }
          >
            Va data una risposta entro un mese dalla richiesta, in qualunque stato sia la pratica.
          </Notice>
        )
      )}

      {!erasure && (
        <NextUpStrip
          officeId={office}
          // Both lists are of the same office, so the count still tells «all taken» from «none».
          submittedTotal={
            counts && !(practice || assignee || priority || deferredSearch)
              ? (counts.submitted ?? 0)
              : null
          }
        />
      )}

      {/* The status tabs on one rule, the active one underlined in ink. On a phone the tabs wrap
          as chips: a row that scrolls sideways hides the last tabs behind the screen edge. */}
      <div className="mt-5 sm:border-b sm:border-line">
        <div role="group" aria-label="Stato" className="flex flex-wrap gap-1.5 sm:gap-x-5">
          {STATUS_ORDER.map((key) => {
            const active = !erasure && key === status;
            const count = counts?.[key];
            return (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                title={CASE_STATUS[key].hint}
                onClick={() => setParam("stato", key === "submitted" ? "" : key)}
                className={cn(
                  "flex h-8 shrink-0 items-center gap-2 text-sm transition-colors duration-100",
                  "max-sm:rounded-full max-sm:px-3",
                  "sm:-mb-px sm:h-10 sm:border-b-2",
                  active
                    ? "font-semibold text-ink max-sm:bg-sunk sm:border-ink"
                    : "text-ink-2 hover:text-ink max-sm:border max-sm:border-line sm:border-transparent",
                )}
              >
                {CASE_STATUS[key].label}
                {count === undefined ? (
                  <span aria-hidden className="h-3.5 w-5 animate-pulse rounded-xs bg-sunk" />
                ) : (
                  <span
                    className={cn(
                      "tabular min-w-5 text-center text-[0.8125rem] font-medium",
                      // The one count that is work waiting carries the data hue.
                      key === "submitted" && count > 0
                        ? "rounded-full bg-stamp px-1.5 leading-5 text-on-stamp"
                        : "text-ink-3",
                    )}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className={cn("mt-4 flex flex-wrap items-center gap-2", erasure && "hidden")}>
        <div className="relative min-w-0 flex-[1_1_0%] md:min-w-52 md:flex-[1_1_13rem]">
          <Search
            className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-ink-3"
            aria-hidden
          />
          <input
            ref={searchRef}
            type="search"
            name="q"
            aria-keyshortcuts="/"
            onKeyDown={(event) => {
              if (event.key !== "Escape") return;
              setSearch("");
              setParam("q", "");
              event.currentTarget.blur();
            }}
            autoComplete="off"
            spellCheck={false}
            maxLength={QUEUE_SEARCH_MAX}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onBlur={() => setParam("q", search.trim())}
            placeholder={narrow ? "Nome o codice" : "Cerca per nome o codice pratica…"}
            aria-label="Cerca pratiche"
            // One way to clear: our button, not also the browser's own × of type="search".
            className="peer h-10 w-full rounded-sm bg-surface ps-9 pe-9 text-sm ring-1 ring-line-field ring-inset placeholder:text-ink-3 focus:ring-2 focus:ring-stamp focus:outline-none md:h-8 [&::-webkit-search-cancel-button]:appearance-none"
          />
          {!search && (
            <kbd
              aria-hidden
              className="pointer-events-none absolute end-2.5 top-1/2 hidden -translate-y-1/2 rounded-xs px-1.5 font-mono text-xs text-ink-3 ring-1 ring-line-strong peer-focus:hidden md:block"
            >
              /
            </kbd>
          )}
          {search && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setParam("q", "");
              }}
              className="absolute end-1 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-sm text-ink-3 hover:text-ink md:size-7"
              aria-label="Cancella ricerca"
            >
              <X className="size-4" />
            </button>
          )}
        </div>
        {/* The three filters wrap together under the search, never one alone on a line. On a
            phone they take the first screen: there they wait behind one button, in a sheet. */}
        {/* Chosen by CSS, not by script: the first paint on a phone is already the phone's. */}
        <div
          className={cn(
            "grid gap-2 max-md:hidden [&_select]:h-8 [&_select]:text-sm",
            FILTER_ROW[(officeFilter ? 1 : 0) + (sortControl ? 1 : 0)],
          )}
        >
          {filterFields}
          {sortControl}
        </div>
        <Button
          variant="secondary"
          className="md:hidden"
          onClick={() => setFiltersOpen(true)}
          aria-label={
            activeFilters > 0 ? `Filtri, ${activeFilters} attivi` : "Filtri e ordinamento"
          }
        >
          <SlidersHorizontal className="size-4" aria-hidden />
          Filtri
          {activeFilters > 0 && (
            <span className="tabular min-w-5 rounded-full bg-stamp px-1.5 text-center text-xs text-on-stamp">
              {activeFilters}
            </span>
          )}
        </Button>
      </div>
      <Dialog open={filtersOpen} onOpenChange={setFiltersOpen} title="Filtri">
        <div className="grid gap-3">
          {filterFields}
          {sortControl}
        </div>
        <div className="mt-5 flex gap-2">
          {activeFilters > 0 && (
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => {
                const next = new URLSearchParams(params);
                for (const key of ["sportello", "pratica", "assegnatario", "priorita"])
                  next.delete(key);
                if (office) rememberOffice("");
                router.replace(`/console?${next.toString()}` as Route, { scroll: false });
              }}
            >
              Togli i filtri
            </Button>
          )}
          <Button className="flex-1" onClick={() => setFiltersOpen(false)}>
            Mostra i risultati
          </Button>
        </div>
      </Dialog>

      <p role="status" className="sr-only">
        {list.status === "ready"
          ? `${casesLabel(items.length)}: ${erasure ? "richieste di cancellazione" : CASE_STATUS[status].label.toLowerCase()}`
          : ""}
      </p>
      <section aria-busy={list.status === "loading" || list.refreshing} className="mt-4">
        {list.status === "error" && !list.data ? (
          <Notice
            tone="danger"
            size="page"
            title="Impossibile caricare le pratiche."
            action={
              <Button variant="secondary" onClick={() => void list.reload()}>
                Riprova
              </Button>
            }
          >
            {list.error.message}
          </Notice>
        ) : list.status === "loading" && !list.data ? (
          <QueueSkeleton />
        ) : items.length === 0 ? (
          erasure ? (
            <Notice tone="ok" size="page" title="Nessuna richiesta di cancellazione aperta." />
          ) : queueIsIdle(counts) && counts && !filtered ? (
            <FirstSteps
              counts={counts}
              onNewCase={() => setCreatingTrial(true)}
              fallback={emptyQueue}
            />
          ) : (
            emptyQueue
          )
        ) : (
          <>
            {/* One table straight on the sheet: grey heads over a rule, then rows split by rules.
                It overhangs the text column by 12px so a row's hover fill has room. */}
            <div className="-mx-3 border-b border-line">
              <div
                className={cn(
                  "flex items-center border-b border-line text-[0.8125rem] font-medium text-ink-3",
                  !admin && "max-md:hidden",
                )}
              >
                {admin && (
                  <SelectAll
                    checked={allSelected}
                    mixed={!allSelected && selected.length > 0}
                    count={selectable.length}
                    onChange={() =>
                      setSelection({
                        query,
                        ids: allSelected ? new Set() : new Set(selectable.map((item) => item.id)),
                      })
                    }
                  />
                )}
                <div
                  className={cn(
                    "hidden h-9 flex-1 items-center gap-4 px-3 md:grid",
                    COLUMNS,
                    admin && "ps-1",
                  )}
                >
                  <span>Cittadino</span>
                  <span>Pratica</span>
                  <span>Documenti</span>
                  <span>Da guardare</span>
                  <span className="text-end">Aggiornata</span>
                </div>
                {admin && (
                  <span className="ps-1 md:hidden">
                    {allSelected ? "Deseleziona tutte" : "Seleziona tutte le visibili"}
                  </span>
                )}
              </div>
              <ul className="divide-y divide-line">
                {items.map((item) => (
                  <QueueRow
                    key={item.id}
                    item={item}
                    selection={
                      admin
                        ? {
                            checked: selectedIds.has(item.id),
                            disabled:
                              !selectedIds.has(item.id) && selectedIds.size >= ASSIGN_CASES_MAX,
                            onToggle: () => toggle(item.id),
                          }
                        : null
                    }
                  />
                ))}
              </ul>
            </div>
            {nextCursor && (
              <div className="mt-4 grid justify-items-center gap-2">
                {!loadMoreFailed && (
                  <LoadMoreSentinel key={nextCursor} onVisible={() => void loadMore()} />
                )}
                {loadMoreFailed && (
                  <Notice tone="danger">
                    Non è stato possibile caricare altre pratiche. Riprova.
                  </Notice>
                )}
                <Button variant="secondary" loading={loadingMore} onClick={() => void loadMore()}>
                  Mostra altre
                </Button>
              </div>
            )}
          </>
        )}
      </section>

      {admin && selected.length > 0 && (
        <QueueAssign
          selected={selected}
          currentOperatorId={operator.id}
          onClear={() => setSelection({ query, ids: new Set() })}
          onDone={assignmentDone}
        />
      )}
      <NewCaseDialog open={creatingTrial} onOpenChange={setCreatingTrial} />
    </PageContainer>
  );
}

const EMPTY: ReadonlySet<string> = new Set();
// The filter row by how many selects it holds (three, plus the office and the sort when shown):
// about 11.5rem each, so the row keeps its proportions as it grows.
const FILTER_ROW = [
  "flex-[0_1_34.5rem] sm:grid-cols-3",
  "flex-[0_1_46rem] sm:grid-cols-4",
  "flex-[0_1_57.5rem] sm:grid-cols-5",
] as const;

function SelectAll({
  checked,
  mixed,
  count,
  onChange,
}: {
  checked: boolean;
  mixed: boolean;
  count: number;
  onChange: () => void;
}) {
  return (
    <label className="grid h-9 w-11 shrink-0 cursor-pointer place-items-center max-md:h-11">
      <input
        type="checkbox"
        checked={checked}
        ref={(node) => {
          if (node) node.indeterminate = mixed;
        }}
        onChange={onChange}
        aria-label={
          checked
            ? count === 1
              ? "Deseleziona la pratica"
              : "Deseleziona tutte le pratiche"
            : count === 1
              ? "Seleziona l’unica pratica visibile"
              : `Seleziona tutte le ${count} pratiche visibili`
        }
        className="size-4.5 accent-stamp"
      />
    </label>
  );
}

/** The queue's columns, shared by the head band, the rows and the skeleton. */
const COLUMNS =
  "md:grid-cols-[minmax(13.75rem,2fr)_minmax(0,1fr)_8rem_8.5rem_5.5rem] xl:grid-cols-[minmax(17.5rem,2fr)_minmax(0,1fr)_10rem_10rem_6rem]";

function QueueRow({
  item,
  selection,
}: {
  item: CaseListItem;
  selection: { checked: boolean; disabled: boolean; onToggle: () => void } | null;
}) {
  const router = useRouter();
  const { documentsDone, documentsRequired } = item.progress;
  const docPercent = documentsRequired ? (documentsDone / documentsRequired) * 100 : 0;
  const href = `/console/pratiche/${item.id}` as Route;
  // Prefetch on intent, not on sight: scrolling hundreds of cases must not fire hundreds of
  // requests. Only the route's code is fetched; opening the case itself is what gets audited.
  const prefetch = () => router.prefetch(href);
  const name = item.citizenName ?? "Cittadino senza nome";
  const documents = (
    <span className="tabular text-sm whitespace-nowrap text-ink-2">
      <span className="sr-only">Documenti pronti: </span>
      {documentsDone}/{documentsRequired}
    </span>
  );
  return (
    // Rows off screen skip layout and paint: long queues scroll as lightly as short ones.
    <li
      // Hover and selection colour the whole row, checkbox cell included.
      className={cn(
        "flex transition-colors duration-100 [contain-intrinsic-size:auto_4.5rem] [content-visibility:auto] md:[contain-intrinsic-size:auto_3.5rem]",
        selection?.checked
          ? "bg-stamp-wash"
          : "has-[a:focus-visible]:bg-paper [@media(hover:hover)]:has-[a:hover]:bg-paper",
      )}
    >
      {selection && (
        // Outside the link: a checkbox inside an anchor would open the case on every tick.
        <label className="grid w-11 shrink-0 cursor-pointer place-items-center self-stretch has-[:disabled]:cursor-not-allowed">
          <input
            type="checkbox"
            checked={selection.checked}
            disabled={selection.disabled}
            onChange={selection.onToggle}
            aria-label={`Seleziona ${item.citizenName ?? "pratica"} ${item.reference}`}
            className="size-4.5 accent-stamp disabled:opacity-40"
          />
        </label>
      )}
      <Link
        href={href}
        prefetch={false}
        onPointerEnter={prefetch}
        onFocus={prefetch}
        className={cn(
          "grid min-h-18 min-w-0 flex-1 content-center gap-x-4 gap-y-1 px-3 py-2 focus-visible:outline-offset-[-2px] md:min-h-14 md:items-center",
          COLUMNS,
          selection && "ps-1",
        )}
      >
        {/* Two lines on every screen: who and what is wrong, then where the case stands. One
            height for every row, whatever the wait or the flags. */}
        <span className="grid min-w-0 gap-0.5">
          <span className="flex min-w-0 items-center gap-3">
            <span
              dir="auto"
              className="min-w-0 flex-1 truncate text-[0.9375rem] leading-5 font-semibold"
              title={name}
            >
              {name}
            </span>
            <span className="shrink-0 md:hidden">
              <Problems item={item} />
            </span>
          </span>
          <span className="flex min-w-0 flex-nowrap items-center gap-x-2 overflow-hidden text-[0.8125rem] leading-[1.125rem] text-ink-3">
            <span className="shrink-0 font-mono text-xs" translate="no">
              {item.reference}
            </span>
            {item.language !== "it" && (
              <span className="shrink-0 rounded-xs bg-folder px-1.5 text-xs text-ink-2">
                {LANGUAGE_IT[item.language]}
              </span>
            )}
            {item.waiting && <Waiting waiting={item.waiting} />}
            {item.erasureRequestedAt && (
              <span
                className="inline-flex min-w-0 items-center gap-1 font-medium text-danger"
                title="Il cittadino chiede la cancellazione dei suoi dati"
              >
                <Trash2 className="size-3.5 shrink-0" aria-hidden />
                <span className="truncate">
                  Chiede la cancellazione · entro il{" "}
                  {formatDeadline(erasureDeadline(item.erasureRequestedAt))}
                </span>
              </span>
            )}
            <span className="ms-auto shrink-0 md:hidden">{documents}</span>
          </span>
        </span>
        <span className="min-w-0 max-md:hidden">
          <span className="sr-only">Pratica: </span>
          <span className="block truncate text-sm" title={practiceName(item)}>
            {practiceName(item)}
          </span>
          <span
            className="block truncate text-[0.8125rem] text-ink-3"
            title={item.assignee ? item.assignee.name : item.office?.name}
          >
            {item.assignee ? item.assignee.name : item.office?.name}
          </span>
        </span>
        <span className="flex items-center gap-2 max-md:hidden">
          <span className="h-1 flex-1 overflow-hidden rounded-full bg-sunk">
            {/* scaleX, not width: a refresh that moves the bar stays on the compositor. */}
            <span
              className={cn(
                "block h-full origin-left rounded-full transition-transform duration-200 ease-(--ease-out) rtl:origin-right",
                docPercent >= 100 ? "bg-ok" : "bg-stamp",
              )}
              style={{ transform: `scaleX(${Math.min(100, docPercent) / 100})` }}
            />
          </span>
          {documents}
        </span>
        <span className="max-md:hidden">
          <Problems item={item} />
        </span>
        <span className="text-sm text-ink-3 max-md:hidden md:text-end">
          <time dateTime={item.updatedAt}>{timeAgo(item.updatedAt)}</time>
        </span>
      </Link>
    </li>
  );
}

const practiceName = (item: CaseListItem) =>
  item.practice ? PRACTICE_SHORT[item.practice.id] : "Da capire";

/**
 * How long the case has waited, always short: the clock and «3 g». Past the threshold nobody
 * took it in time, and the clock turns warn.
 */
function Waiting({ waiting }: { waiting: NonNullable<CaseListItem["waiting"]> }) {
  const said = waiting.overdue
    ? `${waitLong(waiting.days)}, oltre i 2 giorni lavorativi`
    : waitLong(waiting.days);
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1",
        waiting.overdue && "font-medium text-warn",
      )}
      title={waiting.overdue ? `${said}: nessuno l’ha presa in carico` : said}
    >
      <Clock className="size-3.5" aria-hidden />
      <span aria-hidden>{waitShort(waiting.days)}</span>
      <span className="sr-only">{said}</span>
    </span>
  );
}

/**
 * What needs a look, as one datum per row and one red mark at most: the blockers (a 6 px dot in
 * danger, the number in ink), then the warnings in grey. The AI's reading is a word only when it
 * changes what to open (nearly ready, quick review) or someone is waiting for an answer; its
 * count of points stays in the tooltip.
 */
function Problems({ item }: { item: CaseListItem }) {
  const ai = item.aiPriority;
  const aiPoints = ai === "attention" ? (item.aiAttention ?? 0) : 0;
  const parts = [
    item.blockers > 0 &&
      `${item.blockers === 1 ? "1 problema bloccante" : `${item.blockers} problemi bloccanti`} (documenti obbligatori mancanti e altro che impedisce di segnarla pronta)`,
    item.warnings > 0 && (item.warnings === 1 ? "1 avviso" : `${item.warnings} avvisi`),
    ai === "attention" &&
      `${aiPoints === 1 ? "1 punto" : `${aiPoints || "Alcuni"} punti`} da guardare secondo il controllo incrociato dell’AI tra dichiarazioni e documenti`,
    ai && ai !== "attention" && `Suggerimento dell’AI: ${PRIORITY[ai].badge.toLowerCase()}`,
  ].filter(Boolean) as string[];
  const sign =
    ai === "near_ready" || ai === "quick_review" ? (
      <span className="inline-flex items-center gap-1 text-ink-2">
        <CheckCheck className="size-3.5 text-ok" aria-hidden />
        {PRIORITY[ai].badge}
      </span>
    ) : ai === "citizen_question" ? (
      <span className="inline-flex items-center gap-1 text-ink-2">
        <MessageCircleQuestion className="size-3.5 text-stamp" aria-hidden />
        <span className="max-xl:sr-only">Ha scritto</span>
      </span>
    ) : null;
  const content = (
    <span className="tabular flex min-w-0 items-center gap-2 text-sm whitespace-nowrap">
      {item.blockers > 0 && (
        <span className="inline-flex items-center gap-1.5 font-medium text-ink">
          <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-danger" />
          {item.blockers === 1 ? "1 bloccante" : `${item.blockers} bloccanti`}
        </span>
      )}
      {item.warnings > 0 && (
        <span className="text-ink-3">
          {item.blockers > 0 ? "+" : ""}
          {item.warnings === 1 ? "1 avviso" : `${item.warnings} avvisi`}
        </span>
      )}
      {item.blockers === 0 && item.warnings === 0 && !sign && (
        <span className="text-ink-3">{ai === "attention" ? "Punti dell’AI" : "Nessuno"}</span>
      )}
      {item.blockers === 0 && sign}
    </span>
  );
  if (parts.length === 0) return content;
  return (
    <Tooltip label={parts.join(" · ")}>
      <span className="inline-flex min-w-0">
        {content}
        <span className="sr-only">: {parts.join(", ")}</span>
      </span>
    </Tooltip>
  );
}

// Each response object is new on every fetch: the first time one is rendered is when it arrived.
const ARRIVED = new WeakMap<object, Date>();
function arrivedAt(data: object) {
  let at = ARRIVED.get(data);
  if (!at) ARRIVED.set(data, (at = new Date()));
  return at;
}

const clock = new Intl.DateTimeFormat("it-IT", { hour: "2-digit", minute: "2-digit" });

type Priority = NonNullable<CaseListItem["aiPriority"]>;

// Suggestions to order the work, never a decision on the case: the operator still reviews all.
const PRIORITY: Record<Priority, { filter: string; badge: string; tone: Tone }> = {
  near_ready: {
    filter: "Quasi pronte",
    badge: "Quasi pronta",
    tone: "ok",
  },
  citizen_question: {
    filter: "Il cittadino ha scritto",
    badge: "Ha scritto allo sportello",
    tone: "stamp",
  },
  attention: {
    filter: "Da guardare con attenzione",
    badge: "Punti da guardare",
    tone: "warn",
  },
  quick_review: {
    filter: "Revisione rapida",
    badge: "Revisione rapida",
    tone: "ok",
  },
};

// Said as a sentence: «Nessuna pratica: chiuse» read like a form field.
const EMPTY_TITLE: Record<CaseStatus, string> = {
  submitted: "Nessuna pratica da revisionare",
  in_review: "Nessuna pratica in revisione",
  needs_citizen: "Nessuna pratica in attesa del cittadino",
  ready: "Nessuna pratica pronta",
  intake: "Nessuna pratica in compilazione",
  closed: "Nessuna pratica chiusa",
};

function EmptyQueue({
  status,
  filtered,
  search,
  narrowed,
  elsewhere,
  onClearSearch,
  onClearFilters,
}: {
  status: CaseStatus;
  filtered: boolean;
  search: string;
  /** A practice, operator or priority filter is on (not only the search). */
  narrowed: boolean;
  /** Another tab has cases for the same search and filters. */
  elsewhere: boolean;
  onClearSearch: () => void;
  onClearFilters: () => void;
}) {
  // Searched for nothing that exists, in any tab: say what the search looks at, not «try the
  // other tabs» when they are all at zero.
  if (search && !narrowed && !elsewhere)
    return (
      <EmptyState
        icon={Search}
        title={`Nessuna pratica per «${search}»`}
        action={
          <Button variant="secondary" onClick={onClearSearch}>
            <X className="size-4" aria-hidden />
            Svuota la ricerca
          </Button>
        }
      >
        Cerca per cognome, nome o codice (AV-…).
      </EmptyState>
    );
  return (
    <EmptyState
      icon={Inbox}
      title={filtered ? "Nessuna pratica con questi filtri" : EMPTY_TITLE[status]}
      action={
        filtered ? (
          <Button variant="secondary" onClick={onClearFilters}>
            <X className="size-4" aria-hidden />
            Togli i filtri
          </Button>
        ) : (
          status === "submitted" && (
            <Button asChild variant="secondary">
              <Link href="/console/sportelli">Stampa il QR dello sportello</Link>
            </Button>
          )
        )
      }
    >
      {filtered
        ? elsewhere
          ? "Nessun risultato in questa scheda: guarda le altre o cerca un altro nome."
          : "Nessun risultato in nessuna scheda: togli un filtro o cerca un altro nome."
        : status === "submitted"
          ? "Quando un cittadino invia il suo fascicolo, compare qui."
          : CASE_STATUS[status].hint + "."}
    </EmptyState>
  );
}

function QueueSkeleton() {
  // The table as it will be: same band, same columns, same row height, so nothing jumps.
  return (
    <>
      <p role="status" className="sr-only">
        Caricamento delle pratiche…
      </p>
      <div className="-mx-3 border-b border-line" aria-hidden>
        <div className="h-9 border-b border-line max-md:hidden" />
        <div className="divide-y divide-line">
          {Array.from({ length: 6 }, (_, i) => (
            <div
              key={i}
              className={cn(
                "grid min-h-18 items-center gap-x-4 gap-y-2 px-3 py-2 md:min-h-14",
                COLUMNS,
              )}
            >
              <div className="grid gap-2">
                <Skeleton className={cn("h-4", i % 2 ? "w-2/5" : "w-1/2")} />
                <Skeleton className="h-3 w-1/3" />
              </div>
              <div className="grid gap-2 max-md:hidden">
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-3 w-1/2" />
              </div>
              <Skeleton className="h-1 max-md:hidden" />
              <Skeleton className="h-3 w-10 max-md:hidden" />
              <Skeleton className="h-3 w-14 justify-self-end max-md:hidden" />
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

/**
 * Starts loading older cases a screen before the end of the list, so scrolling rarely meets a
 * wait. Fires once per page (remounted with each cursor); the button stays for keyboards.
 */
function LoadMoreSentinel({ onVisible }: { onVisible: () => void }) {
  const ref = useRef<HTMLSpanElement>(null);
  const latest = useRef(onVisible);
  useEffect(() => {
    latest.current = onVisible;
  });
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        latest.current();
      },
      { rootMargin: "800px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return <span ref={ref} aria-hidden />;
}
