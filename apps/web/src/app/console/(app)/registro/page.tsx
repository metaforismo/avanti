"use client";

import { AlertTriangle, ChevronDown, Download, Search, SearchX } from "lucide-react";
import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import type { Route } from "next";
import type { AuditAction, AuditEvent, AuditPage, OperatorSummary } from "@avanti/contracts";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { PageContainer, PageHeader } from "@/components/ui/page-header";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Skeleton } from "@/components/ui/skeleton";
import { apiFetch, ApiRequestError } from "@/lib/api";
import { formatDateTime } from "@/lib/console/labels";
import { useOperator } from "@/lib/console/operator-context";
import { useDownload } from "@/lib/console/use-download";
import { useResource } from "@/lib/console/use-resource";
import { cn } from "@/lib/cn";
import { PANEL } from "@/components/console/admin/panel";

/** The questions a CAF manager actually asks, each answered by one kind of event. */
const QUESTIONS: { label: string; action?: AuditAction }[] = [
  { label: "Tutte le attività" },
  { label: "Accessi non riusciti", action: "auth.login_failed" },
  { label: "Accessi", action: "auth.login_succeeded" },
  { label: "Esportazioni di fascicoli", action: "case.exported" },
  { label: "Prospetti DSU consultati", action: "dsu_sheet.viewed" },
  { label: "Elenchi documenti stampati", action: "citizen.checklist_printed" },
  { label: "Rapporti del pilota", action: "pilot_report.exported" },
  { label: "Documenti scaricati", action: "document.downloaded" },
  { label: "Documenti scaricati in ZIP", action: "documents.archive_downloaded" },
  { label: "Link rigenerati", action: "case.link_regenerated" },
  { label: "Promemoria ai cittadini", action: "citizen.reminder_sent" },
  { label: "Cancellazioni definitive", action: "case.deleted" },
  { label: "Cancellazioni per fine conservazione", action: "case.retention_deleted" },
  { label: "Password reimpostate", action: "operator.password_reset" },
  { label: "Operatori disattivati", action: "operator.deactivated" },
  { label: "Parametri modificati", action: "settings.updated" },
];

const PERIODS = [
  { key: "1", label: "Oggi", days: 1 },
  { key: "7", label: "7 giorni", days: 7 },
  { key: "30", label: "30 giorni", days: 30 },
  { key: "90", label: "90 giorni", days: 90 },
] as const;

/** Midnight in the browser's day, n-1 days ago: "today" means since this morning. */
function since(days: number) {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (days - 1));
  return start.toISOString();
}

export default function AuditLogPage() {
  const operator = useOperator();
  if (operator.role !== "admin") {
    return (
      <PageContainer width="3xl" centered className="py-16 text-center lg:py-16">
        <h1 className="font-display text-2xl font-semibold">Registro riservato</h1>
        <p className="mt-2 text-ink-2">Il registro delle attività lo consulta un amministratore.</p>
      </PageContainer>
    );
  }
  return <AuditLog />;
}

function AuditLog() {
  const [period, setPeriod] = useState<(typeof PERIODS)[number]["key"]>("7");
  const [question, setQuestion] = useState(0);
  const [operatorId, setOperatorId] = useState("");
  const [reference, setReference] = useState("");
  const [appliedReference, setAppliedReference] = useState("");
  const operators = useResource<OperatorSummary[]>("/api/operators");

  const query = useMemo(() => {
    const q = new URLSearchParams({ from: since(PERIODS.find((p) => p.key === period)!.days) });
    const action = QUESTIONS[question]?.action;
    if (action) q.set("action", action);
    if (operatorId) q.set("operatorId", operatorId);
    if (appliedReference) q.set("reference", appliedReference);
    return q.toString();
  }, [period, question, operatorId, appliedReference]);

  const page = useResource<AuditPage>(`/api/audit?${query}`);
  const [more, setMore] = useState<{ query: string; items: AuditEvent[]; cursor: string | null }>();
  const [loadingMore, setLoadingMore] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const files = useDownload();
  const extra = more?.query === query ? more : undefined;
  const items = [...(page.data?.items ?? []), ...(extra?.items ?? [])];
  const cursor = extra ? extra.cursor : (page.data?.nextCursor ?? null);
  const names = new Map((operators.data ?? []).map((op) => [op.id, op.name]));

  async function loadMore() {
    if (!cursor) return;
    setLoadingMore(true);
    setProblem(null);
    try {
      const next = await apiFetch<AuditPage>(
        `/api/audit?${query}&cursor=${encodeURIComponent(cursor)}`,
      );
      setMore({ query, items: [...(extra?.items ?? []), ...next.items], cursor: next.nextCursor });
    } catch (err) {
      setProblem(
        `Altre attività non caricate. ${err instanceof ApiRequestError ? err.message : "Riprova."}`,
      );
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <PageContainer width="wide">
      <PageHeader
        className="items-start"
        title="Registro attività"
        lead="Chi ha fatto cosa, e quando: per rispondere a un interessato o a un controllo. Il registro non contiene dati personali dei cittadini."
        actions={
          <Button
            variant="secondary"
            size="sm"
            loading={files.pending !== null}
            onClick={async () => {
              setProblem(null);
              const failed = await files.download(
                `/api/audit/export.csv?${query}`,
                "registro-attivita.csv",
              );
              if (failed) setProblem(`Esportazione non riuscita. ${failed}`);
            }}
          >
            <Download className="size-4" aria-hidden />
            Esporta CSV
          </Button>
        }
      />

      <div className="mt-5 flex flex-wrap items-center gap-2">
        <SegmentedControl
          label="Periodo"
          value={period}
          options={PERIODS.map((p) => ({ value: p.key, label: p.label }))}
          onChange={setPeriod}
        />
        <Select
          compact
          wrapperClassName="w-60"
          className="h-8 text-sm"
          aria-label="Cosa cerchi"
          value={question}
          onChange={(e) => setQuestion(Number(e.target.value))}
        >
          {QUESTIONS.map((q, i) => (
            <option key={q.label} value={i}>
              {q.label}
            </option>
          ))}
        </Select>
        <Select
          compact
          wrapperClassName="w-52"
          className="h-8 text-sm"
          aria-label="Operatore"
          value={operatorId}
          onChange={(e) => setOperatorId(e.target.value)}
        >
          <option value="">Tutti gli operatori</option>
          {(operators.data ?? []).map((op) => (
            <option key={op.id} value={op.id}>
              {op.name}
              {op.active ? "" : " (disattivato)"}
            </option>
          ))}
        </Select>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setAppliedReference(reference.trim().toUpperCase());
          }}
          className="relative"
        >
          <Search
            className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-ink-3"
            aria-hidden
          />
          <Input
            type="search"
            aria-label="Codice pratica"
            placeholder="Codice pratica"
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            onBlur={() => setAppliedReference(reference.trim().toUpperCase())}
            maxLength={64}
            className="h-8 w-48 ps-9 font-mono text-sm placeholder:font-sans [&::-webkit-search-cancel-button]:appearance-none"
            spellCheck={false}
          />
        </form>
      </div>

      {problem && (
        <Notice
          tone="danger"
          className="mt-4"
          onDismiss={() => setProblem(null)}
          dismissLabel="Chiudi avviso"
        >
          {problem}
        </Notice>
      )}

      <section aria-busy={page.status === "loading"} className="mt-5">
        {page.status === "error" && !page.data ? (
          <Notice
            tone="danger"
            size="page"
            title="Registro non disponibile."
            action={
              <Button variant="secondary" onClick={() => page.reload()}>
                Riprova
              </Button>
            }
          >
            {page.error.message}
          </Notice>
        ) : !page.data ? (
          <Skeleton className="h-64 rounded-md" />
        ) : items.length === 0 ? (
          <EmptyState icon={SearchX} title="Nessuna attività con questi filtri.">
            Allarga il periodo o scegli «Tutte le attività».
          </EmptyState>
        ) : (
          <>
            <div className={cn(PANEL, "overflow-hidden")}>
              <div
                aria-hidden
                className="hidden h-9 items-center gap-4 border-b border-line px-4 text-[0.8125rem] font-medium text-ink-3 md:grid md:grid-cols-[11rem_minmax(0,1fr)_10rem]"
              >
                <span>Quando</span>
                <span>Attività</span>
                <span className="text-end">Pratica</span>
              </div>
              <ol className="divide-y divide-line">
                {groupRuns(items).map((run) => (
                  <EventRun key={run[0]!.id} run={run} names={names} />
                ))}
              </ol>
            </div>
            {cursor && (
              <div className="mt-4 flex justify-center">
                <Button
                  variant="secondary"
                  size="sm"
                  loading={loadingMore}
                  onClick={() => void loadMore()}
                >
                  Mostra altre
                </Button>
              </div>
            )}
          </>
        )}
      </section>
    </PageContainer>
  );
}

/**
 * Same actor, same case and either the same action (a citizen answering 30 questions) or the
 * same minute (an operator who opens a case and asks for a document): one line, the newest.
 */
function sameRun(a: AuditEvent, b: AuditEvent) {
  return (
    a.actor.type === b.actor.type &&
    a.actor.id === b.actor.id &&
    a.case?.id === b.case?.id &&
    a.subjectOperatorId === b.subjectOperatorId &&
    a.action !== "auth.login_failed" &&
    b.action !== "auth.login_failed" &&
    ((a.action === b.action && a.label === b.label) ||
      formatDateTime(a.at) === formatDateTime(b.at))
  );
}

function groupRuns(events: AuditEvent[]) {
  const runs: AuditEvent[][] = [];
  for (const event of events) {
    const last = runs.at(-1);
    if (last && sameRun(last[0]!, event)) last.push(event);
    else runs.push([event]);
  }
  return runs;
}

/** A run of identical events, folded to its newest one; every event stays one click away. */
function EventRun({ run, names }: { run: AuditEvent[]; names: Map<string, string> }) {
  const [open, setOpen] = useState(false);
  const first = run[0]!;
  if (run.length === 1) return <EventRow event={first} names={names} />;
  if (open) return run.map((event) => <EventRow key={event.id} event={event} names={names} />);
  // Different actions in the same minute read as one sentence: «Revisione iniziata · Integrazione…».
  const labels = [...new Set(run.map((event) => event.label))];
  return (
    <EventRow
      event={first}
      names={names}
      label={
        labels.length > 3
          ? `${labels.slice(0, 2).join(" · ")} e altre ${labels.length - 2}`
          : labels.join(" · ")
      }
      repeat={
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={`Mostra una per una le ${run.length} attività, dalle ${formatDateTime(run.at(-1)!.at)}`}
          className="ms-2 inline-flex h-6 min-w-6 items-center gap-0.5 rounded-full bg-sunk px-2 align-[1px] text-[0.8125rem] font-semibold text-ink-2 tabular-nums hover:bg-line hover:text-ink focus-visible:ring-2 focus-visible:ring-stamp focus-visible:outline-none"
        >
          ×{run.length}
          <ChevronDown className="size-3" aria-hidden />
        </button>
      }
    />
  );
}

function EventRow({
  event,
  names,
  label = event.label,
  repeat,
}: {
  event: AuditEvent;
  names: Map<string, string>;
  label?: string;
  repeat?: ReactNode;
}) {
  const failed = event.action === "auth.login_failed";
  const actor =
    event.actor.type === "citizen"
      ? "Cittadino"
      : event.actor.type === "system"
        ? "Sistema"
        : (names.get(event.actor.id ?? "") ?? "Operatore");
  const subject =
    event.subjectOperatorId && event.subjectOperatorId !== event.actor.id
      ? names.get(event.subjectOperatorId)
      : undefined;

  return (
    <li className="grid gap-1 px-4 py-3 transition-colors duration-100 hover:bg-sunk/40 md:grid-cols-[11rem_minmax(0,1fr)_10rem] md:items-center md:gap-4">
      <time dateTime={event.at} className="text-sm text-ink-3 tabular-nums">
        {formatDateTime(event.at)}
      </time>
      <p className="min-w-0 text-sm">
        {/* Who tried a failed login is unknown by definition: only the targeted account is.
            The news is the action: it carries the weight, the name reads as plain ink. */}
        {!failed && <span className="text-ink">{actor}</span>}{" "}
        <span className={cn("font-semibold", failed ? "text-warn" : "text-ink")}>
          {failed && <AlertTriangle className="me-1 inline size-3.5 align-[-2px]" aria-hidden />}
          {label}
        </span>
        {subject && <span className="text-ink-2"> · {subject}</span>}
        {repeat}
      </p>
      <p className="text-sm md:text-end">
        {event.case ? (
          event.case.deleted ? (
            <span className="text-ink-3">{event.case.reference ?? "Pratica"} (eliminata)</span>
          ) : (
            <Link
              href={`/console/pratiche/${event.case.id}` as Route}
              className="font-mono text-stamp hover:underline"
            >
              {event.case.reference ?? "Apri"}
            </Link>
          )
        ) : null}
      </p>
    </li>
  );
}
