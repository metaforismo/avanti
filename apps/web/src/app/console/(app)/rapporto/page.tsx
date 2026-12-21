"use client";

import {
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  CircleDashed,
  Download,
  FileText,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { Route } from "next";
import {
  Suspense,
  useMemo,
  useState,
  type ComponentProps,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import type {
  PilotCount,
  PilotPathSummary,
  PilotReport,
  PilotReportGroup,
  PilotThreshold,
} from "@avanti/contracts";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { PageContainer, PageHeader, SectionHeader } from "@/components/ui/page-header";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Skeleton } from "@/components/ui/skeleton";
import {
  CALENDAR_TIMES_NOTE,
  formatDateTime,
  formatMinutes,
  LANGUAGE_IT,
  MISSING_GROUP_IT,
  PRACTICE_SHORT,
} from "@/lib/console/labels";
import { useOperator } from "@/lib/console/operator-context";
import { useDownload } from "@/lib/console/use-download";
import { useResource } from "@/lib/console/use-resource";
import { cn } from "@/lib/cn";
import { NearReadyPilot } from "@/components/console/near-ready-pilot";
import { PANEL, PanelTitle } from "@/components/console/admin/panel";
import { PerformanceTabs } from "@/components/console/performance-tabs";
import { hiddenBecause } from "./hidden-reason";
import { pooled } from "./pooled";
import { stillMissing, verdict } from "./verdict";

// Calendar days in Italian time, as the report counts them.
const romeDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" });
const isoDay = (date: Date) => romeDay.format(date);
const shiftMonths = (day: string, months: number) => {
  const [y, m] = day.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + months, 1));
  return d.toISOString().slice(0, 10);
};
const lastDayOf = (firstDay: string) => {
  const d = new Date(`${shiftMonths(firstDay, 1)}T00:00:00Z`);
  d.setUTCDate(0);
  return d.toISOString().slice(0, 10);
};

function presets(today: string) {
  const thisMonth = `${today.slice(0, 7)}-01`;
  const lastMonth = shiftMonths(thisMonth, -1);
  const ninety = isoDay(new Date(Date.parse(`${today}T12:00:00Z`) - 89 * 86_400_000));
  return [
    { key: "90", label: "Ultimi 90 giorni", from: ninety, to: today },
    { key: "mese", label: "Questo mese", from: thisMonth, to: today },
    { key: "scorso", label: "Mese scorso", from: lastMonth, to: lastDayOf(lastMonth) },
  ];
}

const numbers = new Intl.NumberFormat("it-IT");
const decimal = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 1 });
const count = (value: PilotCount) =>
  value === null ? "—" : typeof value === "number" ? numbers.format(value) : value;

const longDay = (day: string) =>
  new Intl.DateTimeFormat("it-IT", { dateStyle: "long", timeZone: "UTC" }).format(
    new Date(`${day}T00:00:00Z`),
  );

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
/** The API's own rule, checked before asking: start before end, at most one year. */
function periodError(from: string, to: string) {
  if (!ISO_DAY.test(from) || !ISO_DAY.test(to)) return "Scegli le due date del periodo.";
  if (from > to) return "La data di inizio viene dopo quella di fine.";
  const [y, m, d] = from.split("-");
  if (to >= `${Number(y) + 1}-${m}-${d}`) return "Il periodo può durare al massimo un anno.";
  return null;
}
const percent = (share: number | null) => (share === null ? "—" : `${Math.round(share * 100)}%`);

const THRESHOLD: Record<PilotThreshold["id"], { title: string; target: string }> = {
  net_minutes_saved: {
    title: "Tempo risparmiato",
    target: "Almeno 5 minuti di lavoro in meno per pratica",
  },
  completeness_gain_pp: {
    title: "Pratiche complete",
    target: "Almeno 15 punti in più di persone che al primo appuntamento hanno tutto",
  },
  delivery_rate: {
    title: "Pratiche che arrivano allo sportello",
    target: "Almeno il 70% delle pratiche avviate viene inviata",
  },
};

const OUTCOME: Record<
  PilotThreshold["outcome"],
  { label: string; icon: typeof CheckCircle2; tone: string }
> = {
  raggiunta: { label: "Raggiunta", icon: CheckCircle2, tone: "text-ok" },
  non_raggiunta: { label: "Non raggiunta", icon: XCircle, tone: "text-danger" },
  dati_insufficienti: { label: "Dati insufficienti", icon: CircleDashed, tone: "text-ink-3" },
};

function observed(threshold: PilotThreshold) {
  if (threshold.observed === null) return null;
  if (threshold.unit === "ratio") return percent(threshold.observed);
  if (threshold.unit === "minutes") {
    const minutes = decimal.format(Math.abs(threshold.observed));
    return `${minutes} min ${threshold.observed < 0 ? "in più" : "in meno"}`;
  }
  // One decimal: 14.6 must not read as the 15 it missed.
  return `${threshold.observed > 0 ? "+" : ""}${decimal.format(threshold.observed)} punti`;
}

export default function PilotReportPage() {
  const operator = useOperator();
  if (operator.role !== "admin") {
    return (
      <PageContainer width="3xl" centered className="py-16 text-center lg:py-16">
        <h1 className="font-display text-2xl font-semibold">Rapporto riservato</h1>
        <p className="mt-2 text-ink-2">Il rapporto del pilota lo prepara un amministratore.</p>
      </PageContainer>
    );
  }
  return (
    <Suspense>
      <ReportView />
    </Suspense>
  );
}

function ReportView() {
  const operator = useOperator();
  const router = useRouter();
  const params = useSearchParams();
  const today = isoDay(new Date());
  const choices = useMemo(() => presets(today), [today]);
  // The period lives in the URL, like the queue filters: a report can be linked and reloaded.
  // A hand-edited or outdated link with an impossible period opens the default one instead of
  // waiting forever for a report that is never requested.
  const linked = { from: params.get("dal") ?? "", to: params.get("al") ?? "" };
  const { from, to } = periodError(linked.from, linked.to) ? choices[0]! : linked;
  const linkedOffice = params.get("sportello") ?? "";
  const officeId = operator.offices.some((office) => office.id === linkedOffice)
    ? linkedOffice
    : "";
  const apply = (next: Record<string, string>) => {
    const search = new URLSearchParams(params);
    for (const [key, value] of Object.entries(next))
      if (value) search.set(key, value);
      else search.delete(key);
    router.replace(`/console/rapporto?${search.toString()}` as Route, { scroll: false });
  };
  // Typed dates are drafts until the field is left or Enter is pressed: every keystroke in a
  // year field is a valid date, and each request is audited and counts toward the export limit.
  const [draft, setDraft] = useState<{ from: string; to: string } | null>(null);
  const shown = draft ?? { from, to };
  const commit = () => {
    if (!draft) return;
    if (!periodError(draft.from, draft.to)) apply({ dal: draft.from, al: draft.to });
    else return;
    setDraft(null);
  };
  const onDateKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      commit();
    }
  };
  const invalid = periodError(shown.from, shown.to);
  const validApplied = !periodError(from, to);

  const query = useMemo(() => {
    const q = new URLSearchParams({ from, to });
    if (officeId) q.set("office", officeId);
    return q.toString();
  }, [from, to, officeId]);
  const report = useResource<PilotReport>(validApplied ? `/api/reports/pilot?${query}` : null);
  const data = report.data;
  const active = choices.find((c) => c.from === from && c.to === to)?.key;
  const downloadable = validApplied && !draft;
  const files = useDownload();
  const [saveError, setSaveError] = useState<string | null>(null);
  const register = `/api/reports/pilot/register?${new URLSearchParams({ from, to })}`;
  const save = async (path: string, name: string) => {
    setSaveError(null);
    const failed = await files.download(path, name);
    if (failed) setSaveError(`Download non riuscito. ${failed}`);
  };

  const actions = (
    <>
      <Button
        variant="secondary"
        size="sm"
        disabled={!downloadable}
        loading={downloadable && files.pending?.endsWith("format=pdf")}
        onClick={() => void save(`/api/reports/pilot?${query}&format=pdf`, "rapporto-pilota.pdf")}
      >
        <FileText className="size-4" aria-hidden />
        Scarica PDF
      </Button>
      <Button
        variant="secondary"
        size="sm"
        disabled={!downloadable}
        loading={downloadable && files.pending?.endsWith("format=csv")}
        onClick={() => void save(`/api/reports/pilot?${query}&format=csv`, "rapporto-pilota.csv")}
      >
        <Download className="size-4" aria-hidden />
        Scarica CSV
      </Button>
    </>
  );

  return (
    <PageContainer width="wide">
      <PerformanceTabs />
      <PageHeader
        className="items-start"
        title="Rapporto del pilota"
        lead="Sta funzionando? Numeri aggregati da condividere, senza dati dei cittadini né degli operatori."
        actions={actions}
      />

      {/* One row of 32 px controls: the period first, then the office. */}
      <form
        className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-2"
        onSubmit={(e) => e.preventDefault()}
      >
        <SegmentedControl
          label="Periodi frequenti"
          value={active ?? ""}
          options={choices.map((choice) => ({ value: choice.key, label: choice.label }))}
          onChange={(key) => {
            const choice = choices.find((c) => c.key === key);
            if (!choice) return;
            setDraft(null);
            apply({ dal: choice.from, al: choice.to });
          }}
        />
        <span className="flex flex-wrap items-center gap-x-2 gap-y-2">
          <DateField
            label="Dal"
            value={shown.from}
            max={shown.to || undefined}
            onChange={(e) => setDraft({ ...shown, from: e.target.value })}
            onBlur={commit}
            onKeyDown={onDateKey}
            aria-invalid={draft && invalid ? true : undefined}
            aria-describedby={draft && invalid ? "period-error" : undefined}
          />
          <DateField
            label="Al"
            value={shown.to}
            min={shown.from || undefined}
            onChange={(e) => setDraft({ ...shown, to: e.target.value })}
            onBlur={commit}
            onKeyDown={onDateKey}
            aria-invalid={draft && invalid ? true : undefined}
            aria-describedby={draft && invalid ? "period-error" : undefined}
          />
        </span>
        {operator.offices.length > 1 && (
          <Select
            value={officeId}
            aria-label="Sportello"
            onChange={(e) => apply({ sportello: e.target.value })}
            compact
            className="h-8 text-sm"
          >
            <option value="">Tutti gli sportelli</option>
            {operator.offices.map((office) => (
              <option key={office.id} value={office.id}>
                {office.name}
              </option>
            ))}
          </Select>
        )}
      </form>
      {saveError && (
        <Notice
          tone="danger"
          className="mt-3"
          onDismiss={() => setSaveError(null)}
          dismissLabel="Chiudi avviso"
        >
          {saveError}
        </Notice>
      )}
      {draft && invalid && (
        <Notice tone="danger" id="period-error" className="mt-3">
          {invalid}
        </Notice>
      )}

      {report.status === "error" && !data ? (
        <Notice
          tone="danger"
          size="page"
          className="mt-6"
          title="Rapporto non disponibile."
          action={
            <Button variant="secondary" onClick={() => void report.reload()}>
              Riprova
            </Button>
          }
        >
          {report.error.message}
        </Notice>
      ) : !data ? (
        <div className="mt-6 grid gap-8" aria-hidden>
          <p role="status" className="sr-only">
            Preparazione del rapporto
          </p>
          <Skeleton className="h-72 rounded-md" />
          <Skeleton className="h-48 rounded-md" />
        </div>
      ) : (
        <div
          aria-busy={report.refreshing || undefined}
          className={cn(
            "mt-6 grid gap-8 transition-opacity duration-150",
            report.refreshing && "opacity-60",
          )}
        >
          <p role="status" className="sr-only">
            {report.refreshing
              ? ""
              : `Rapporto dal ${longDay(data.period.from)} al ${longDay(data.period.to)}.`}
          </p>
          {report.status === "error" && (
            <Notice tone="danger">
              {report.error.message} Sotto resta il rapporto precedente.
            </Notice>
          )}
          <Thresholds group={data.total} report={data} />
          <Totals group={data.total} report={data} onOffice={(id) => apply({ sportello: id })} />
          {data.offices.length > 1 && !officeId && <Offices report={data} />}
          <Who group={data.total} />
          <div className="grid gap-3">
            <Fold title="Tempi di calendario e stima del CAF">
              <CalendarTimes group={data.total} report={data} />
            </Fold>
            <Fold title="Pratica «quasi pronta»">
              <NearReadyPilot />
            </Fold>
            <Fold title="Come contiamo">
              <ul className="grid max-w-4xl list-disc gap-2 ps-5 text-sm text-ink-2">
                {data.method.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              {data.timings.enabled && (
                <p className="mt-4 text-sm text-ink-2">
                  Per rifare i conti:{" "}
                  <button
                    type="button"
                    disabled={!downloadable || files.pending !== null}
                    onClick={() => void save(register, "registro-tempi.csv")}
                    className="min-h-11 rounded-sm font-semibold text-stamp underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-stamp focus-visible:outline-none disabled:opacity-50 lg:min-h-8"
                  >
                    scarica i casi del registro (CSV)
                  </button>
                  , una riga per caso e per tutto il CAF, senza sportello, settimana o nomi.
                </p>
              )}
            </Fold>
          </div>
          <p className="-mt-4 text-[0.8125rem] text-ink-3">
            Generato il <span className="tabular">{formatDateTime(data.generatedAt)}</span>. Ogni
            apertura e ogni download finiscono nel{" "}
            <Link href="/console/registro" className="text-stamp underline underline-offset-2">
              registro attività
            </Link>
            .
          </p>
        </div>
      )}
    </PageContainer>
  );
}

/**
 * The native date input (keyboard, screen readers and the phone's own picker come with it),
 * with the calendar icon of the rest of the console in place of the browser's.
 */
function DateField({ label, ...props }: { label: string } & Omit<ComponentProps<"input">, "type">) {
  return (
    <label className="flex items-center gap-2 text-sm text-ink-2">
      <span>{label}</span>
      <span className="relative block">
        <Input
          type="date"
          {...props}
          className={cn(
            "tabular h-8 w-[9.5rem] pe-8 text-sm",
            "[&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-y-0 [&::-webkit-calendar-picker-indicator]:end-0 [&::-webkit-calendar-picker-indicator]:w-8 [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-0",
          )}
        />
        <CalendarDays
          className="pointer-events-none absolute end-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-3"
          aria-hidden
        />
      </span>
    </label>
  );
}

/** The sample against the protocol's minimum, as a bar at its true ratio with both ends named. */
function SampleBar({
  label,
  sample,
  minimum,
}: {
  label: string;
  sample: PilotCount;
  minimum: number;
}) {
  const known = typeof sample === "number";
  const ratio = known ? Math.min(1, sample / minimum) : 0;
  return (
    <div>
      <p className="flex justify-between gap-3 text-[0.8125rem] text-ink-3">
        <span>{label}</span>
        <span className="tabular whitespace-nowrap">
          <span className="font-semibold text-ink">
            {known ? sample : sample === "<5" ? "meno di 5" : "nascosto"}
          </span>{" "}
          di {minimum}
        </span>
      </p>
      <span aria-hidden className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-sunk">
        <span
          className={cn("block h-full rounded-full", ratio >= 1 ? "bg-ink-3" : "bg-line-strong")}
          style={{ transform: `translateX(${(ratio - 1) * 100}%)` }}
        />
      </span>
    </div>
  );
}

/** One path of the register for one threshold: its figure, then how many cases it rests on. */
function PathValue({
  name,
  value,
  detail,
  sample,
  minimum,
}: {
  name: string;
  value: string;
  detail: string | null;
  sample: PilotCount;
  minimum: number;
}) {
  return (
    <div className="grid gap-1.5">
      <p className="flex items-baseline justify-between gap-3 text-sm">
        <span className="text-ink-2">{name}</span>
        <span className="tabular text-end">
          <span className={value === "—" ? "text-ink-3" : "font-semibold"}>{value}</span>
          {detail && <span className="block text-[0.8125rem] text-ink-3">{detail}</span>}
        </span>
      </p>
      <SampleBar label="Casi" sample={sample} minimum={minimum} />
    </div>
  );
}

const median = ({ minutes }: PilotPathSummary) =>
  minutes.median === null ? "—" : `${decimal.format(minutes.median)} min`;
const quartiles = ({ minutes }: PilotPathSummary) =>
  minutes.q1 === null || minutes.q3 === null
    ? null
    : `metà fra ${decimal.format(minutes.q1)} e ${decimal.format(minutes.q3)}`;

/**
 * The screen's answer: is it working, on the three thresholds set before starting. Each shows
 * its outcome, the two paths it compares and how many cases they rest on; then what to go and do
 * so that the ones without an outcome get one.
 */
function Thresholds({ group, report }: { group: PilotReportGroup; report: PilotReport }) {
  const missing = stillMissing(report);
  const { total, practiceId, otherPractices } = report.timings;
  const { avanti, abituale } = total;
  const outside = [
    avanti.untimed !== 0 && `${count(avanti.untimed)} senza tempo`,
    avanti.interrupted !== 0 && `${count(avanti.interrupted)} interrotte`,
    otherPractices !== 0 && `${count(otherPractices)} di altre pratiche`,
  ].filter(Boolean);
  const topMissing = report.timings.missing.filter((m) => typeof m.count === "number").slice(0, 3);
  return (
    <section aria-labelledby="thresholds-title" className="grid gap-4">
      <div>
        <h2 id="thresholds-title" className="text-xl leading-snug font-semibold text-balance">
          {verdict(group.thresholds)}
        </h2>
        <p className="mt-1 text-sm text-ink-2">
          Le tre soglie del pilota, decise prima di iniziare. Sono risultati operativi: non
          dimostrano da soli che il merito sia di Avanti.
        </p>
      </div>
      <div className={PANEL}>
        <ul className="grid divide-y divide-line lg:grid-cols-3 lg:divide-x lg:divide-y-0">
          {group.thresholds.map((threshold) => {
            const outcome = OUTCOME[threshold.outcome];
            const copy = THRESHOLD[threshold.id];
            const value = observed(threshold);
            const minimum = threshold.minimumSample;
            return (
              <li key={threshold.id} className="flex flex-col gap-4 p-5">
                <div>
                  <h3 className="font-semibold">{copy.title}</h3>
                  <p className="mt-0.5 text-[0.8125rem] leading-snug text-ink-3">{copy.target}</p>
                </div>
                <div>
                  <p className="flex items-center gap-2">
                    <outcome.icon className={cn("size-5 shrink-0", outcome.tone)} aria-hidden />
                    <span className={cn("text-lg leading-tight font-semibold", outcome.tone)}>
                      {outcome.label}
                    </span>
                  </p>
                  {value && (
                    <p className="tabular mt-1 text-2xl leading-tight font-semibold">{value}</p>
                  )}
                </div>
                <div className="mt-auto grid gap-4 border-t border-line pt-4">
                  {threshold.id === "delivery_rate" ? (
                    <SampleBar
                      label="Pratiche avviate"
                      sample={threshold.sample}
                      minimum={minimum}
                    />
                  ) : (
                    (
                      [
                        ["Con Avanti", avanti],
                        ["Percorso abituale", abituale],
                      ] as const
                    ).map(([name, path]) =>
                      threshold.id === "net_minutes_saved" ? (
                        <PathValue
                          key={name}
                          name={name}
                          value={median(path)}
                          detail={quartiles(path)}
                          sample={path.minutes.sample}
                          minimum={minimum}
                        />
                      ) : (
                        <PathValue
                          key={name}
                          name={name}
                          value={percent(path.firstVisit.share)}
                          detail={null}
                          sample={path.firstVisit.sample}
                          minimum={minimum}
                        />
                      ),
                    )
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        <p className="border-t border-line px-5 py-3 text-[0.8125rem] leading-snug text-ink-3">
          Minuti di lavoro misurati nel{" "}
          <Link href="/console/tempi" className="text-stamp underline underline-offset-2">
            registro dei tempi
          </Link>
          : mediane, solo {PRACTICE_SHORT[practiceId]}.
          {outside.length > 0 && ` Fuori dal conto: ${outside.join(", ")}.`}
          {topMissing.length > 0 &&
            ` Con Avanti mancava più spesso: ${topMissing
              .map((m) => `${MISSING_GROUP_IT[m.group].toLowerCase()} (${count(m.count)})`)
              .join(", ")}.`}
        </p>
      </div>
      {missing.length > 0 && (
        <div>
          <h3 className="font-semibold">Che cosa manca per decidere</h3>
          <ul className="mt-2 grid gap-1.5 text-sm text-ink-2">
            {missing.map((item) => (
              <li key={item.key} className="flex items-baseline gap-2">
                <CircleDashed
                  className="size-3.5 shrink-0 translate-y-0.5 text-ink-3"
                  aria-hidden
                />
                <span>
                  {item.text}
                  {item.href && (
                    <>
                      {" "}
                      <Link
                        href={item.href as Route}
                        className="font-semibold whitespace-nowrap text-stamp hover:underline"
                      >
                        Apri il registro
                      </Link>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/** A block most readers never open: named, closed, one tap away. Its data waits for the tap. */
function Fold({ title, children }: { title: string; children: ReactNode }) {
  const [opened, setOpened] = useState(false);
  return (
    <details className={cn(PANEL, "group")} onToggle={() => setOpened(true)}>
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-md px-5 py-3 font-semibold focus-visible:ring-2 focus-visible:ring-stamp focus-visible:outline-none [&::-webkit-details-marker]:hidden">
        <span className="flex-1">{title}</span>
        <ChevronDown
          className="size-4 shrink-0 text-ink-3 transition-transform duration-150 group-open:rotate-180"
          aria-hidden
        />
      </summary>
      <div className="px-5 pb-5">{opened && children}</div>
    </details>
  );
}

/** Kept apart from the thresholds on purpose: neither of these is time worked. */
function CalendarTimes({ group, report }: { group: PilotReportGroup; report: PilotReport }) {
  const [toSubmission, review] = group.times;
  const baseline = report.baseline.manualMinutesPerCase;
  return (
    <>
      <dl className="grid divide-line border-y border-line max-sm:divide-y sm:grid-cols-3 sm:divide-x">
        <Tile
          label="Dalla creazione al primo invio"
          value={formatMinutes(toSubmission?.value ?? null)}
          note={
            toSubmission?.value == null
              ? "Servono almeno 5 pratiche misurabili"
              : "Media, comprese pause e attese del cittadino"
          }
        />
        <Tile
          label="Revisione dell’operatore"
          value={formatMinutes(review?.value ?? null)}
          note={
            review?.value == null
              ? "Servono almeno 5 revisioni registrate"
              : "Media, comprese pause"
          }
        />
        <Tile
          label="Prima di Avanti (dichiarato)"
          value={baseline === null ? "—" : formatMinutes(baseline)}
          note={
            baseline === null ? (
              <>
                Facoltativo:{" "}
                <Link
                  href="/console/impostazioni#baseline"
                  className="text-stamp underline underline-offset-2"
                >
                  scrivilo nelle impostazioni
                </Link>
              </>
            ) : (
              "Minuti per pratica stimati dal CAF, non misurati"
            )
          }
        />
      </dl>
      <p className="mt-3 text-[0.8125rem] leading-snug text-ink-3">{CALENDAR_TIMES_NOTE}</p>
    </>
  );
}

function Totals({
  group,
  report,
  onOffice,
}: {
  group: PilotReportGroup;
  report: PilotReport;
  onOffice: (officeId: string) => void;
}) {
  // The API hides a total when another figure of the period is under 5: showing it would let
  // the reader subtract the hidden one (see «Come contiamo»). It is not a missing measurement.
  const hidden = group.starts === null || group.deliveries === null;
  const { reasons, alone } = hiddenBecause(report);
  const why = reasons[0]
    ? `Nascosto perché ${reasons[0].short}${reasons.length > 1 ? " (e non solo: vedi sotto)" : ""}`
    : "Nascosto: un dato del periodo ha meno di 5 pratiche";
  return (
    <section aria-labelledby="totals-title" className="grid gap-4">
      <SectionHeader
        id="totals-title"
        title="Cosa è successo nel periodo"
        lead={`Dal ${longDay(report.period.from)} al ${longDay(report.period.to)}${
          report.period.observedUntilExclusive < report.period.endExclusive
            ? ", fino a oggi: il periodo non è ancora concluso"
            : ""
        }.`}
      />
      <div className={PANEL}>
        <dl className="grid grid-cols-2 lg:grid-cols-4 [&>*]:border-line lg:[&>*+*]:border-s max-lg:[&>*:nth-child(even)]:border-s max-lg:[&>*:nth-child(n+3)]:border-t">
          <Tile
            label="Pratiche avviate"
            value={count(group.starts)}
            note={group.starts === null ? why : "Create nel periodo"}
          />
          <Tile
            label="Inviate, fra le avviate"
            value={count(group.deliveries)}
            note={
              group.deliveries === null
                ? why
                : group.deliveryRate.value === null
                  ? "Percentuale non calcolabile: troppo poche pratiche"
                  : `${percent(group.deliveryRate.value)} delle avviate nel periodo`
            }
          />
          <Tile
            label="Complete al primo invio"
            value={percent(group.completeness.value)}
            note={
              group.completeness.value === null
                ? hidden
                  ? why
                  : "Servono almeno 5 invii con il dato registrato"
                : "Senza problemi bloccanti segnalati da Avanti"
            }
          />
          <Tile
            label="Richieste di integrazione"
            value={count(group.integrations.requests)}
            note={
              group.integrations.requests === null
                ? why
                : `Su ${count(group.integrations.cases)} ${group.integrations.cases === 1 ? "pratica" : "pratiche"}`
            }
          />
        </dl>
      </div>
      <p className="-mt-1 max-w-3xl text-[0.8125rem] leading-snug text-ink-3">
        {hidden && (
          <>
            I totali restano nascosti perché insieme al dettaglio permetterebbero di ricavare i
            gruppi piccoli
            {reasons.length ? `: ${reasons.map((reason) => reason.long).join("; ")}` : ""}.{" "}
          </>
        )}
        «Inviate» conta i primi invii fra le pratiche avviate nel periodo, tutte le pratiche
        comprese. «&lt;5» vuol dire meno di 5.
      </p>
      {hidden && alone.length > 0 && (
        <p className="-mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[0.8125rem]">
          {alone.map((office) => (
            <button
              key={office.id}
              type="button"
              onClick={() => onOffice(office.id)}
              className="inline-flex min-h-8 items-center rounded-sm font-semibold text-stamp hover:underline focus-visible:ring-2 focus-visible:ring-stamp focus-visible:outline-none"
            >
              Mostra solo {office.name}
            </button>
          ))}
        </p>
      )}
    </section>
  );
}

function Offices({ report }: { report: PilotReport }) {
  const { offices } = report;
  const minutes = (id: string | undefined) =>
    report.timings.offices.find((office) => office.officeId === id)?.summary.avanti ?? null;
  const worked = (group: PilotReportGroup) => {
    const path = minutes(group.office?.id);
    return path ? median(path) : "—";
  };
  const th = "h-9 px-4 text-[0.8125rem] font-medium whitespace-nowrap text-ink-3";
  return (
    <section aria-labelledby="offices-title" className="grid gap-4">
      <SectionHeader id="offices-title" title="Per sportello" />
      {/* On a phone each office is a two-line row: the name, then every figure in words. */}
      <ul className={cn(PANEL, "divide-y divide-line px-4 sm:hidden")}>
        {offices.map((group) => (
          <li key={group.office?.id ?? "none"} className="py-3">
            <p className="text-sm font-semibold">{group.office?.name ?? "Senza sportello"}</p>
            <p className="tabular mt-0.5 text-[0.8125rem] text-ink-3">
              Avviate {count(group.starts)} · Inviate {count(group.deliveries)} · Complete{" "}
              {percent(group.completeness.value)} · Integrazioni{" "}
              {count(group.integrations.requests)} · Lavoro con Avanti {worked(group)}
            </p>
          </li>
        ))}
      </ul>
      <div className={cn(PANEL, "overflow-x-auto max-sm:hidden")}>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line">
              <th scope="col" className={cn(th, "w-2/5 text-start")}>
                Sportello
              </th>
              <th scope="col" className={cn(th, "text-end")}>
                Avviate
              </th>
              <th scope="col" className={cn(th, "text-end")}>
                Inviate
              </th>
              <th scope="col" className={cn(th, "text-end")}>
                Complete al primo invio
              </th>
              <th scope="col" className={cn(th, "text-end")}>
                Integrazioni
              </th>
              <th scope="col" className={cn(th, "text-end")}>
                Lavoro con Avanti (mediana)
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {offices.map((group) => (
              <tr key={group.office?.id ?? "none"} className="h-11">
                <th scope="row" className="px-4 text-start font-semibold">
                  {group.office?.name ?? "Senza sportello"}
                </th>
                <Cell value={count(group.starts)} />
                <td className="tabular px-4 text-end">
                  <CellValue value={count(group.deliveries)} />
                  {group.deliveryRate.value !== null && (
                    <span className="ms-1 text-ink-3">({percent(group.deliveryRate.value)})</span>
                  )}
                </td>
                <Cell value={percent(group.completeness.value)} />
                <Cell value={count(group.integrations.requests)} />
                <Cell value={worked(group)} />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="-mt-1 text-[0.8125rem] text-ink-3">
        «—» in una cella: lo sportello ha meno di 5 pratiche, o mostrarla permetterebbe di ricavare
        il dato di un altro.
      </p>
    </section>
  );
}

/** A hidden or missing value is a small grey dash, never a figure-sized one. */
function CellValue({ value }: { value: string }) {
  return value === "—" ? <span className="text-ink-3">—</span> : <>{value}</>;
}

function Cell({ value }: { value: string }) {
  return (
    <td className="tabular px-4 text-end">
      <CellValue value={value} />
    </td>
  );
}

/** Languages and kinds of practice in one panel: the long list in two columns, no half-empty card. */
function Who({ group }: { group: PilotReportGroup }) {
  const languages = pooled(group.starts, group.byLanguage);
  const practices = pooled(group.starts, group.byPractice);
  return (
    <section aria-labelledby="who-title" className={cn(PANEL, "p-5")}>
      <PanelTitle id="who-title">Chi ha usato Avanti</PanelTitle>
      <div className="mt-3 grid gap-x-10 gap-y-6 lg:grid-cols-3">
        <Distribution
          title="Lingue usate dai cittadini"
          className="lg:col-span-2"
          columns
          rows={languages.shown.map((r) => ({
            key: r.language,
            label: LANGUAGE_IT[r.language],
            count: r.count,
          }))}
          rest={
            languages.rest && {
              label: "Altre lingue",
              names: languages.rest.cells.map((r) => LANGUAGE_IT[r.language].toLowerCase()),
              count: languages.rest.count,
            }
          }
        />
        <Distribution
          title="Tipi di pratica"
          rows={practices.shown.map((r) => ({
            key: r.practiceId ?? "none",
            label: r.practiceId ? PRACTICE_SHORT[r.practiceId] : "Non ancora classificata",
            count: r.count,
          }))}
          rest={
            practices.rest && {
              label: "Altri tipi",
              names: practices.rest.cells.map((r) =>
                r.practiceId ? PRACTICE_SHORT[r.practiceId] : "non classificate",
              ),
              count: practices.rest.count,
            }
          }
        />
      </div>
    </section>
  );
}

function Distribution({
  title,
  rows,
  rest,
  columns = false,
  className,
}: {
  title: string;
  rows: { key: string; label: string; count: PilotCount }[];
  /** Groups under 5, pooled: one row with their sum, named in small type underneath. */
  rest: { label: string; names: string[]; count: number } | null;
  columns?: boolean;
  className?: string;
}) {
  return (
    <div className={className}>
      <h3 className="text-[0.8125rem] text-ink-3">{title}</h3>
      {rows.length === 0 && !rest ? (
        <p className="mt-2 text-sm text-ink-3">Nessuna pratica nel periodo.</p>
      ) : (
        <dl className={cn("mt-1 text-sm", columns && "gap-x-10 sm:columns-2")}>
          {rows.map((row) => (
            <div
              key={row.key}
              className="flex h-9 break-inside-avoid items-center justify-between gap-3 border-b border-line"
            >
              <dt className="truncate text-ink-2">{row.label}</dt>
              <dd className="tabular font-semibold">
                <CellValue value={count(row.count)} />
              </dd>
            </div>
          ))}
          {rest && (
            <div className="flex min-h-9 break-inside-avoid items-center justify-between gap-3 border-b border-line py-1.5">
              <dt className="min-w-0 text-ink-2">
                {rest.label}
                <span
                  className="block truncate text-[0.8125rem] text-ink-3"
                  title={rest.names.join(", ")}
                >
                  {rest.names.join(", ")}
                </span>
              </dt>
              <dd className="tabular font-semibold">{count(rest.count)}</dd>
            </div>
          )}
        </dl>
      )}
    </div>
  );
}

function Tile({ label, value, note }: { label: string; value: string; note?: ReactNode }) {
  return (
    <div className="px-4 py-4 sm:px-5">
      <dt className="text-[0.8125rem] text-ink-3">{label}</dt>
      <dd
        className={cn(
          "tabular mt-1 text-2xl leading-tight font-semibold",
          value === "—" && "text-base leading-[1.875rem] text-ink-3",
        )}
      >
        {value}
      </dd>
      {note && <dd className="mt-1 text-[0.8125rem] leading-snug text-ink-3">{note}</dd>}
    </div>
  );
}
