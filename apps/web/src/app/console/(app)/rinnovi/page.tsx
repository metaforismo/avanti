"use client";

import { ArrowRight, Inbox, Link2, Mail, RefreshCw, Users } from "lucide-react";
import Link from "next/link";
import { useMemo, useRef, useState, type RefObject } from "react";
import type { Route } from "next";
import type {
  CreateRenewalsResponse,
  RenewalItem,
  RenewalsResponse,
  RenewalStatus,
} from "@avanti/contracts";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Select } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { PageContainer, PageHeader } from "@/components/ui/page-header";
import { Pill } from "@/components/ui/pill";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip } from "@/components/ui/tooltip";
import { apiFetch, ApiRequestError } from "@/lib/api";
import { formatDateTime, type Tone } from "@/lib/console/labels";

import { useResource } from "@/lib/console/use-resource";
import { cn } from "@/lib/cn";
import { PANEL } from "@/components/console/admin/panel";
import { useReturnFocus } from "@/components/console/admin/use-return-focus";

const formatDate = (iso: string) =>
  new Intl.DateTimeFormat("it-IT", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Rome",
  }).format(new Date(iso));

const STATUSES: { key: RenewalStatus; label: string; hint: string }[] = [
  { key: "not_invited", label: "Da invitare", hint: "Nessun rinnovo ancora preparato" },
  { key: "invited", label: "Invitati", hint: "Hanno il link, devono confermare il nucleo" },
  { key: "started", label: "Iniziati", hint: "Hanno confermato il nucleo e stanno rispondendo" },
  { key: "submitted", label: "Inviati", hint: "Il rinnovo è arrivato allo sportello" },
];

const INVITATION: Record<
  CreateRenewalsResponse["items"][number]["invitation"],
  { label: string; tone: Tone }
> = {
  queued: { label: "Email in partenza", tone: "ok" },
  disabled: { label: "Inviti email spenti", tone: "muted" },
  no_email: { label: "Senza email", tone: "warn" },
  no_consent: { label: "Senza consenso all'email", tone: "warn" },
  rate_limited: { label: "Email già inviata di recente", tone: "muted" },
  existing: { label: "Già preparato", tone: "muted" },
};

/** The API takes at most 50 sources per request. */
const BATCH = 50;

/**
 * From October the CAF prepares the next year's campaign (ISEE expires on 31 December, see
 * docs/research/isee-renewals.md); before that, the current year.
 */
function campaignYear(now = new Date()) {
  const parts = new Intl.DateTimeFormat("it-IT", {
    year: "numeric",
    month: "numeric",
    timeZone: "Europe/Rome",
  }).formatToParts(now);
  const year = Number(parts.find((p) => p.type === "year")?.value);
  const month = Number(parts.find((p) => p.type === "month")?.value);
  return month >= 10 ? year + 1 : year;
}

const countAll = (counts: RenewalsResponse["counts"]) =>
  counts.not_invited + counts.invited + counts.started + counts.submitted;

const people = (n: number) => (n === 1 ? "1 persona" : `${n} persone`);

export default function RenewalsPage() {
  const suggested = useMemo(() => campaignYear(), []);
  const [chosenYear, setChosenYear] = useState<number | null>(null);
  const [status, setStatus] = useState<RenewalStatus>("not_invited");
  // After «Prepara» the selection bar goes away: focus then lands on the current tab.
  const activeTab = useRef<HTMLButtonElement>(null);
  const [returnTo, remember] = useReturnFocus(activeTab);
  const [more, setMore] = useState<{ items: RenewalItem[]; next: string | null } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  // Bumped whenever the list starts over, so a late "Mostra altre famiglie" page is dropped.
  const generation = useRef(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    response: CreateRenewalsResponse;
    names: Map<string, string | null>;
  } | null>(null);
  const [confirmRegenerate, setConfirmRegenerate] = useState(false);
  const [withdrawing, setWithdrawing] = useState<RenewalItem | null>(null);
  const [withdrawPending, setWithdrawPending] = useState(false);

  async function withdraw(item: RenewalItem) {
    setWithdrawPending(true);
    setError(null);
    try {
      await apiFetch(`/api/renewals/${encodeURIComponent(item.sourceCaseId)}/renewal-consent`, {
        method: "PUT",
        body: { consented: false },
      });
      generation.current++;
      setMore(null);
      void list.reload();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : "Revoca non riuscita. Riprova.");
    } finally {
      setWithdrawPending(false);
      setWithdrawing(null);
    }
  }

  // The first year with something to renew is the useful one: in the pilot's first autumn
  // the CAF has no files from last year yet, only from this one.
  const probe = useResource<RenewalsResponse>(
    chosenYear === null ? `/api/renewals?year=${suggested}&status=all&limit=1` : null,
  );
  const probeTotal = probe.data ? countAll(probe.data.counts) : null;
  // A failed probe falls back to the suggested year: the list then shows its own error.
  const year =
    chosenYear ??
    (probe.status === "error"
      ? suggested
      : probeTotal === null
        ? null
        : probeTotal === 0
          ? suggested + 1
          : suggested);
  const shownYear = year ?? suggested;

  const list = useResource<RenewalsResponse>(
    year === null ? null : `/api/renewals?year=${year}&status=${status}&limit=${BATCH}`,
  );
  // Only an answer for the year and status on screen: the previous one may linger while loading.
  const data = list.status === "ready" && !list.refreshing ? list.data : null;
  const total = data ? countAll(data.counts) : null;

  function reset() {
    generation.current++;
    setMore(null);
    setSelected(new Set());
  }

  const items = [...(data?.items ?? []), ...(more?.items ?? [])];
  const next = more ? more.next : (data?.nextAfter ?? null);
  const selectable = status === "not_invited" || status === "invited";
  const allSelected = items.length > 0 && items.every((item) => selected.has(item.sourceCaseId));

  async function loadMore() {
    if (!next || loadingMore || year === null) return;
    const requested = generation.current;
    setLoadingMore(true);
    try {
      const page = await apiFetch<RenewalsResponse>(
        `/api/renewals?year=${year}&status=${status}&limit=${BATCH}&after=${encodeURIComponent(next)}`,
      );
      if (generation.current !== requested) return;
      setMore((current) => ({
        items: [...(current?.items ?? []), ...page.items],
        next: page.nextAfter,
      }));
    } catch (err) {
      setError(
        err instanceof ApiRequestError ? err.message : "Non è stato possibile caricare altri.",
      );
    } finally {
      setLoadingMore(false);
    }
  }

  async function prepare(regenerateLinks: boolean) {
    const ids = [...selected].slice(0, BATCH);
    if (ids.length === 0 || pending || year === null) return;
    setPending(true);
    setError(null);
    try {
      const response = await apiFetch<CreateRenewalsResponse>("/api/renewals", {
        method: "POST",
        body: { sourceCaseIds: ids, year, regenerateLinks },
      });
      const names = new Map(items.map((item) => [item.sourceCaseId, item.citizenName]));
      setResult({ response, names });
      setSelected(new Set());
      generation.current++;
      setMore(null);
      void list.reload();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : "Rinnovi non preparati. Riprova.");
    } finally {
      setPending(false);
      setConfirmRegenerate(false);
    }
  }

  function toggle(id: string) {
    setSelected((current) => {
      const nextSet = new Set(current);
      if (nextSet.has(id)) nextSet.delete(id);
      else if (nextSet.size < BATCH) nextSet.add(id);
      return nextSet;
    });
  }

  return (
    <PageContainer width="wide" className="pb-28 lg:pb-28">
      <PageHeader
        className="items-start"
        title="Rinnovi ISEE"
        lead={`Le famiglie che hanno fatto l'ISEE ${shownYear - 1} con voi. Il rinnovo ${shownYear} riparte da nucleo e documenti già raccolti: il cittadino conferma chi vive con lui e risponde solo alle domande del nuovo anno.`}
        actions={
          <Select
            value={String(shownYear)}
            aria-label="Anno del rinnovo"
            compact
            className="h-8 text-sm"
            onChange={(e) => {
              setChosenYear(Number(e.target.value));
              reset();
            }}
          >
            {[suggested - 1, suggested, suggested + 1].map((y) => (
              <option key={y} value={y}>
                Rinnovo {y} (ISEE {y - 1})
              </option>
            ))}
          </Select>
        }
      />

      <div
        role="group"
        aria-label="Stato"
        className="mt-5 flex w-fit max-w-full [scrollbar-width:none] gap-0.5 overflow-x-auto rounded-sm bg-sunk p-0.5 [&::-webkit-scrollbar]:hidden"
      >
        {STATUSES.map(({ key, label, hint }) => {
          const active = key === status;
          const count = data?.counts[key];
          return (
            <button
              key={key}
              type="button"
              ref={active ? activeTab : undefined}
              aria-pressed={active}
              title={hint}
              onClick={() => {
                setStatus(key);
                reset();
              }}
              className={cn(
                "flex h-8 shrink-0 items-center gap-2 rounded-xs border px-3 text-sm transition-colors duration-100",
                "focus-visible:ring-2 focus-visible:ring-stamp focus-visible:outline-none",
                active
                  ? "border-line bg-surface font-semibold text-ink"
                  : "border-transparent text-ink-2 hover:text-ink",
              )}
            >
              {label}
              {count !== undefined && (
                <span
                  className={cn(
                    "tabular text-[0.8125rem]",
                    active ? "font-semibold text-ink" : "font-normal text-ink-3",
                  )}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {error && (
        <Notice tone="danger" className="mt-4" onDismiss={() => setError(null)}>
          {error}
        </Notice>
      )}

      <p role="status" className="sr-only">
        {data
          ? `${items.length === 1 ? "1 famiglia" : `${items.length} famiglie`}: ${STATUSES.find((s) => s.key === status)?.label}`
          : ""}
      </p>
      <section aria-busy={list.status === "loading" || list.refreshing} className="mt-5">
        {list.status === "error" ? (
          <Notice
            tone="danger"
            size="page"
            title="Impossibile caricare i rinnovi."
            action={
              <Button variant="secondary" onClick={() => void list.reload()}>
                Riprova
              </Button>
            }
          >
            {list.error.message}
          </Notice>
        ) : !data ? (
          <div className="grid gap-2">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-16 rounded-md" />
            ))}
          </div>
        ) : items.length === 0 ? (
          total === 0 ? (
            <EmptyState
              icon={RefreshCw}
              title={`Nessuna pratica ISEE ${shownYear - 1} da rinnovare`}
            >
              Qui compaiono le pratiche ISEE ordinario dell&apos;anno prima arrivate allo sportello
              e ancora conservate. Ogni rinnovo riparte dal loro nucleo e dai documenti ancora
              validi.
            </EmptyState>
          ) : (
            <EmptyState icon={Inbox} title="Nessuna famiglia in questo stato">
              {status === "not_invited"
                ? "Avete già preparato il rinnovo per tutte le famiglie dell'anno scorso."
                : "Le famiglie compaiono qui man mano che avanzano."}
            </EmptyState>
          )
        ) : (
          <>
            <div className={cn(PANEL, "overflow-hidden")}>
              <div className="hidden h-9 grid-cols-[2rem_minmax(0,1.6fr)_7rem_minmax(0,1.4fr)_minmax(0,1fr)] items-center gap-4 border-b border-line px-4 text-[0.8125rem] font-medium text-ink-3 md:grid">
                {selectable ? (
                  <label className="-m-1.5 inline-flex size-7.5 cursor-pointer items-center justify-center">
                    <input
                      type="checkbox"
                      aria-label="Seleziona tutte le famiglie mostrate"
                      checked={allSelected}
                      onChange={() =>
                        setSelected(
                          allSelected
                            ? new Set()
                            : new Set(items.slice(0, BATCH).map((item) => item.sourceCaseId)),
                        )
                      }
                      className="size-4.5 accent-stamp"
                    />
                  </label>
                ) : (
                  <span />
                )}
                <span>Famiglia</span>
                <span>Nucleo</span>
                <span>Documenti dell&apos;anno scorso</span>
                <span>{status === "not_invited" ? "Rinnovo: da preparare" : "Rinnovo"}</span>
              </div>
              <ul className="divide-y divide-line">
                {items.map((item) => (
                  <RenewalRow
                    key={item.sourceCaseId}
                    item={item}
                    selectable={selectable}
                    checked={selected.has(item.sourceCaseId)}
                    onToggle={() => toggle(item.sourceCaseId)}
                    onWithdraw={() => {
                      remember();
                      setWithdrawing(item);
                    }}
                  />
                ))}
              </ul>
            </div>
            {next && (
              <div className="mt-4 grid justify-items-center">
                <Button variant="secondary" loading={loadingMore} onClick={() => void loadMore()}>
                  Mostra altre famiglie
                </Button>
              </div>
            )}
            <p className="mt-4 text-sm text-ink-3">
              I documenti «validi» vanno bene anche per il nuovo anno secondo i controlli
              automatici; quelli «da aggiornare» sono scaduti o dell&apos;anno sbagliato. La
              verifica resta all&apos;operatore.
            </p>
          </>
        )}
      </section>

      {selected.size > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface shadow-dock lg:start-60">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-10">
            <p className="text-sm">
              <span className="tabular font-semibold">{selected.size}</span>{" "}
              {selected.size === 1 ? "famiglia selezionata" : "famiglie selezionate"}
              {selected.size >= BATCH && (
                <span className="text-ink-3"> (al massimo {BATCH} per volta)</span>
              )}
            </p>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setSelected(new Set())}>
                Annulla
              </Button>
              {status === "not_invited" ? (
                <Button
                  loading={pending}
                  onClick={() => {
                    remember();
                    void prepare(false);
                  }}
                >
                  <RefreshCw className="size-4" aria-hidden />
                  {selected.size === 1 ? "Prepara il rinnovo" : `Prepara ${selected.size} rinnovi`}
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  onClick={() => {
                    remember();
                    setConfirmRegenerate(true);
                  }}
                >
                  <Link2 className="size-4" aria-hidden />
                  {selected.size === 1 ? "Nuovo link" : `Nuovi link per ${selected.size}`}
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      <Dialog
        open={confirmRegenerate}
        onOpenChange={setConfirmRegenerate}
        returnFocusTo={returnTo}
        title="Generare nuovi link?"
        description="I link inviati prima smettono di funzionare subito. Serve quando un cittadino ha perso il suo o non l'ha mai ricevuto."
      >
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirmRegenerate(false)}>
            Annulla
          </Button>
          <Button loading={pending} onClick={() => void prepare(true)}>
            Genera i nuovi link
          </Button>
        </div>
      </Dialog>

      <Dialog
        open={withdrawing !== null}
        onOpenChange={(open) => !open && setWithdrawing(null)}
        returnFocusTo={returnTo}
        title="Revocare l'avviso email?"
        description="Usalo quando il cittadino chiede di non ricevere più l'email per il rinnovo. Vale per tutta la famiglia in questo CAF; se resta solo il promemoria, viene cancellato subito."
      >
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setWithdrawing(null)}>
            Annulla
          </Button>
          <Button
            variant="danger"
            loading={withdrawPending}
            onClick={() => withdrawing && void withdraw(withdrawing)}
          >
            Revoca l&apos;avviso
          </Button>
        </div>
      </Dialog>

      {result && (
        <ResultDialog result={result} returnTo={returnTo} onClose={() => setResult(null)} />
      )}
    </PageContainer>
  );
}

function RenewalRow({
  item,
  selectable,
  checked,
  onToggle,
  onWithdraw,
}: {
  item: RenewalItem;
  selectable: boolean;
  checked: boolean;
  onToggle: () => void;
  onWithdraw: () => void;
}) {
  const name = item.citizenName ?? "Cittadino senza nome";
  const { valid, toUpdate, toVerify } = item.documents;
  return (
    <li
      className={cn(
        "grid gap-x-4 gap-y-1.5 px-4 py-3 transition-colors duration-100 hover:bg-sunk/40 md:grid-cols-[2rem_minmax(0,1.6fr)_7rem_minmax(0,1.4fr)_minmax(0,1fr)] md:items-center",
        checked && "bg-stamp-wash/50",
      )}
    >
      {selectable ? (
        // The label widens the 18 px box to a 30 px target without moving it.
        <label className="-m-1.5 inline-flex size-7.5 cursor-pointer items-center justify-center">
          <input
            type="checkbox"
            checked={checked}
            onChange={onToggle}
            aria-label={`Seleziona ${name}, ${item.reference}`}
            className="size-4.5 accent-stamp"
          />
        </label>
      ) : (
        <span className="hidden md:block" />
      )}
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold" title={name}>
          {name}
        </span>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="font-mono text-[0.8125rem] whitespace-nowrap text-ink-3" translate="no">
            {item.reference}
          </span>
          {item.sourceKind === "reminder" && (
            <span
              className="rounded-xs bg-folder px-1.5 text-[0.8125rem] text-ink-2"
              title={
                item.reminderExpiresAt
                  ? `Il fascicolo è stato cancellato a fine conservazione: restano contatto e nucleo, fino al ${formatDate(item.reminderExpiresAt)}.`
                  : "Il fascicolo è stato cancellato a fine conservazione: restano contatto e nucleo."
              }
            >
              Solo promemoria
            </span>
          )}
        </span>
      </span>
      <span className="flex items-center gap-1.5 text-sm text-ink-2">
        <Users className="size-4 text-ink-3" aria-hidden />
        {people(item.householdCount)}
      </span>
      {/* Counts in words, one colour only on what needs doing: no row of three pills. */}
      <span className="tabular flex flex-wrap gap-x-2 text-sm text-ink-2">
        {valid > 0 && (
          <span>
            {valid} {valid === 1 ? "valido" : "validi"}
          </span>
        )}
        {toUpdate > 0 && <span className="font-semibold text-warn">{toUpdate} da aggiornare</span>}
        {toVerify > 0 && <span>{toVerify} da verificare</span>}
        {valid + toUpdate + toVerify === 0 && <span className="text-ink-3">Nessuno</span>}
      </span>
      <span className="min-w-0 text-sm text-ink-2">
        {item.renewalCaseId ? (
          <Link
            href={`/console/pratiche/${item.renewalCaseId}` as Route}
            className="group/open inline-flex items-center gap-1 font-semibold text-stamp hover:underline"
          >
            Apri il rinnovo
            <ArrowRight
              className="size-3.5 transition-transform duration-150 ease-(--ease-out) group-hover/open:translate-x-0.5"
              aria-hidden
            />
          </Link>
        ) : null}
        {item.lastInvitedAt && (
          <span className="block text-[0.8125rem] text-ink-3">
            Link del {formatDateTime(item.lastInvitedAt)}
          </span>
        )}
        {/* Only the exception is written: «no» is the usual case and would repeat on every row. */}
        {item.renewalContactConsent && (
          <span className="flex flex-wrap items-center gap-x-2 text-[0.8125rem] text-ink-3">
            <Tooltip label="Ha chiesto l'avviso email per il rinnovo">
              <span
                role="img"
                tabIndex={0}
                aria-label="Avviso email chiesto"
                className="inline-flex size-6 items-center justify-center rounded-xs focus-visible:ring-2 focus-visible:ring-stamp focus-visible:outline-none"
              >
                <Mail className="size-3.5 text-ink-2" aria-hidden />
              </span>
            </Tooltip>
            <button
              type="button"
              onClick={onWithdraw}
              className="inline-flex min-h-6 items-center rounded-xs font-semibold text-ink-2 underline underline-offset-2 hover:text-danger focus-visible:ring-2 focus-visible:ring-stamp focus-visible:outline-none"
              aria-label={`Revoca l'avviso email di ${name}`}
            >
              Revoca
            </button>
          </span>
        )}
      </span>
    </li>
  );
}

/** The links exist only now: the dialog says so and puts each one a click away. */
function ResultDialog({
  result: { response, names },
  returnTo,
  onClose,
}: {
  result: { response: CreateRenewalsResponse; names: Map<string, string | null> };
  returnTo: RefObject<HTMLElement | null>;
  onClose: () => void;
}) {
  const withLink = response.items.filter((item) => item.citizenLink);
  const emailed = response.items.filter((item) => item.invitation === "queued").length;
  const byHand = withLink.length - emailed;
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      returnFocusTo={returnTo}
      title={withLink.length === 1 ? "Rinnovo preparato" : `${withLink.length} rinnovi preparati`}
      className="sm:max-w-2xl"
    >
      <div className="grid gap-4">
        {withLink.length > 0 && (
          <Notice tone="info" role="none">
            {emailed > 0 &&
              `${emailed} ${emailed === 1 ? "riceve" : "ricevono"} il link per email. `}
            {byHand > 0 &&
              `${byHand} ${byHand === 1 ? "link va consegnato" : "link vanno consegnati"} da voi: copiali adesso, dopo non si vedono più. `}
            Se un link si perde, se ne genera uno nuovo da «Invitati».
          </Notice>
        )}
        <ul className="divide-y divide-line rounded-md border border-line">
          {response.items.map((item) => (
            <li key={item.caseId} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
              <span className="min-w-0 flex-1">
                <span
                  className="block truncate font-semibold"
                  title={names.get(item.sourceCaseId) ?? undefined}
                >
                  {names.get(item.sourceCaseId) ?? "Cittadino senza nome"}
                </span>
                <span className="font-mono text-[0.8125rem] text-ink-3" translate="no">
                  {item.reference}
                </span>
              </span>
              <Pill className="text-[0.8125rem]" tone={INVITATION[item.invitation].tone} size="xs">
                {INVITATION[item.invitation].label}
              </Pill>
              {item.citizenLink && (
                <CopyButton value={item.citizenLink} size="sm" variant="secondary" />
              )}
            </li>
          ))}
        </ul>
        <div className="flex justify-end">
          <Button onClick={onClose}>Fatto</Button>
        </div>
      </div>
    </Dialog>
  );
}
