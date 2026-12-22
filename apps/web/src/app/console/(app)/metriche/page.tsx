"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import type { Route } from "next";
import { ArrowRight, Check } from "lucide-react";
import type { CaseListResponse, Metrics, PilotTimingsOverview } from "@avanti/contracts";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { PageContainer, PageHeader } from "@/components/ui/page-header";
import { Pill } from "@/components/ui/pill";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Skeleton } from "@/components/ui/skeleton";
import { DailyChart } from "@/components/console/daily-chart";
import { LANGUAGE_IT, PRACTICE_SHORT } from "@/lib/console/labels";
import { PANEL, PanelTitle } from "@/components/console/admin/panel";
import { PerformanceTabs } from "@/components/console/performance-tabs";
import { useOperator } from "@/lib/console/operator-context";
import { useResource } from "@/lib/console/use-resource";
import { change, weekAnswer, weeklyActions } from "@/lib/console/weekly-actions";
import { cn } from "@/lib/cn";

const RANGES = [
  { days: 7, label: "7 giorni" },
  { days: 30, label: "30 giorni" },
  { days: 90, label: "90 giorni" },
] as const;
const RANGE_OPTIONS = RANGES.map((range) => ({ value: String(range.days), label: range.label }));

// Calendar days in Italian time: toISOString() would drop "today" between 00:00 and 02:00.
const romeDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" });
const isoDay = (date: Date) => romeDay.format(date);

const shortDay = new Intl.DateTimeFormat("it-IT", {
  day: "numeric",
  month: "short",
  timeZone: "Europe/Rome",
});
const shortDayYear = new Intl.DateTimeFormat("it-IT", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Europe/Rome",
});

const numbers = new Intl.NumberFormat("it-IT");

const percent = (share: number | null) => (share === null ? "—" : `${Math.round(share * 100)}%`);

export default function MetricsPage() {
  return (
    <Suspense>
      <MetricsView />
    </Suspense>
  );
}

function MetricsView() {
  const operator = useOperator();
  const router = useRouter();
  const params = useSearchParams();
  // Filters live in the URL, like the queue: shareable and kept on reload.
  const requestedDays = Number(params.get("giorni"));
  const days = RANGES.some((r) => r.days === requestedDays) ? requestedDays : 30;
  const officeId = params.get("sportello") ?? "";
  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    const search = next.toString();
    router.replace((search ? `/console/metriche?${search}` : "/console/metriche") as Route, {
      scroll: false,
    });
  };

  const [now] = useState(() => Date.now());
  const paths = useMemo(() => {
    // `days` calendar days that end `ago` days before today, both ends included.
    const metrics = (length: number, ago = 0) => {
      const end = now - ago * 86_400_000;
      const q = new URLSearchParams({
        from: isoDay(new Date(end - (length - 1) * 86_400_000)),
        to: isoDay(new Date(end)),
      });
      if (officeId) q.set("officeId", officeId);
      return `/api/metrics?${q}`;
    };
    const queue = new URLSearchParams({ limit: "1" });
    if (officeId) queue.set("officeId", officeId);
    return {
      week: metrics(7),
      before: metrics(7, 7),
      period: metrics(days),
      queue: `/api/cases?${queue}`,
      from: new Date(now - 6 * 86_400_000),
      to: new Date(now),
    };
  }, [now, days, officeId]);
  const office = operator.offices.find((o) => o.id === officeId);
  const week = useResource<Metrics>(paths.week);
  const before = useResource<Metrics>(paths.before);
  const period = useResource<Metrics>(paths.period);
  const queue = useResource<CaseListResponse>(paths.queue);
  const register = useResource<PilotTimingsOverview>(
    operator.pilotTimings ? "/api/pilot-timings" : null,
  );
  const failed = [week, before, queue].find((r) => r.status === "error" && !r.data);

  return (
    <PageContainer width="wide">
      <PerformanceTabs />
      <PageHeader
        className="items-start"
        title="Questa settimana"
        lead={
          <>
            <span className="tabular whitespace-nowrap">
              {shortDay.format(paths.from)} – {shortDayYear.format(paths.to)}
            </span>
            {" · "}
            {office?.name ?? "tutti gli sportelli"}
          </>
        }
        actions={
          operator.offices.length > 1 && (
            <Select
              value={officeId}
              onChange={(e) => setParam("sportello", e.target.value)}
              aria-label="Sportello"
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
          )
        }
      />

      {failed ? (
        <Notice
          tone="danger"
          size="page"
          className="mt-6"
          title="Numeri non disponibili."
          action={
            <Button
              variant="secondary"
              onClick={() => [week, before, queue].forEach((r) => r.reload())}
            >
              Riprova
            </Button>
          }
        />
      ) : !week.data || !before.data || !queue.data ? (
        <WeekSkeleton />
      ) : (
        <div
          aria-busy={week.refreshing || undefined}
          className={cn(
            "mt-6 grid gap-8 transition-opacity duration-150",
            week.refreshing && "opacity-60",
          )}
        >
          <section aria-labelledby="week-title" className="grid gap-5">
            <h2
              id="week-title"
              className="max-w-3xl text-xl leading-snug font-semibold text-balance"
            >
              {weekAnswer(week.data, queue.data.waitingOverdue)}
            </h2>
            <WeekNumbers week={week.data} before={before.data} />
          </section>
          <Actions
            queue={queue.data}
            register={register.data}
            registerOn={operator.pilotTimings}
            admin={operator.role === "admin"}
            office={officeId}
          />
        </div>
      )}

      <section aria-labelledby="period-title" className="mt-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="period-title" className="text-lg font-semibold">
            Pratiche nel periodo
          </h2>
          <SegmentedControl
            label="Periodo"
            value={String(days)}
            options={RANGE_OPTIONS}
            onChange={(value) => setParam("giorni", value === "30" ? "" : value)}
          />
        </div>
        {period.status === "error" && !period.data ? (
          <Notice
            tone="danger"
            className="mt-4"
            action={
              <Button variant="secondary" size="sm" onClick={() => void period.reload()}>
                Riprova
              </Button>
            }
          >
            Grafico non disponibile.
          </Notice>
        ) : !period.data ? (
          <div aria-hidden className="mt-4 grid gap-4 lg:grid-cols-3">
            <Skeleton className="h-96 rounded-md lg:col-span-2" />
            <Skeleton className="h-96 rounded-md" />
          </div>
        ) : (
          <div
            aria-busy={period.refreshing || undefined}
            className={cn(
              "mt-4 grid gap-4 transition-opacity duration-150 lg:grid-cols-3",
              period.refreshing && "opacity-60",
            )}
          >
            <DailyChart daily={period.data.daily} className="lg:col-span-2" />
            <WhoPanel metrics={period.data} />
          </div>
        )}
      </section>
    </PageContainer>
  );
}

/** The final layout with grey bars where the figures go: nothing moves when the data lands. */
function WeekSkeleton() {
  return (
    <div className="mt-6 grid gap-8">
      <p role="status" className="sr-only">
        Caricamento della settimana
      </p>
      <div className="grid gap-5">
        <Skeleton className="h-7 w-full max-w-xl" />
        <Skeleton className="h-28 rounded-md" />
      </div>
      <Skeleton className="h-48 rounded-md" />
    </div>
  );
}

/** Four numbers, each saying where it comes from: counted by Avanti, or only checked by it. */
function WeekNumbers({ week, before }: { week: Metrics; before: Metrics }) {
  const tiles = [
    {
      label: "Arrivate",
      value: numbers.format(week.casesSubmitted),
      note: change(week.casesSubmitted, before.casesSubmitted),
      source: "Misurato",
    },
    {
      label: "Segnate pronte",
      value: numbers.format(week.casesReady),
      note: change(week.casesReady, before.casesReady),
      source: "Misurato",
    },
    {
      label: "Rimandate al cittadino",
      value: percent(week.needsCitizenRate),
      note:
        before.needsCitizenRate === null
          ? "delle arrivate, almeno una volta"
          : `delle arrivate; ${percent(before.needsCitizenRate)} nei 7 giorni prima`,
      source: "Misurato",
    },
    {
      label: "Complete al primo invio",
      value: percent(week.completeAtFirstSubmission),
      note:
        before.completeAtFirstSubmission === null
          ? "senza problemi segnalati da Avanti"
          : `${percent(before.completeAtFirstSubmission)} nei 7 giorni prima`,
      source: "Controllo automatico",
    },
  ];
  return (
    <dl
      className={cn(
        PANEL,
        "grid grid-cols-2 lg:grid-cols-4 [&>*]:border-line lg:[&>*+*]:border-s max-lg:[&>*:nth-child(even)]:border-s max-lg:[&>*:nth-child(n+3)]:border-t",
      )}
    >
      {tiles.map((tile) => (
        <div key={tile.label} className="flex flex-col px-4 py-4 sm:px-5">
          <dt className="text-sm text-ink-2">{tile.label}</dt>
          <dd
            className={cn(
              "tabular mt-1 text-[1.75rem] leading-tight font-semibold",
              tile.value === "—" && "text-base leading-[2.1875rem] text-ink-3",
            )}
          >
            {tile.value}
          </dd>
          <dd className="mt-1 text-[0.8125rem] leading-snug text-ink-3">{tile.note}</dd>
          <dd className="mt-auto pt-2 text-[0.8125rem] leading-snug text-ink-3">{tile.source}</dd>
        </div>
      ))}
    </dl>
  );
}

function Actions({
  queue,
  register,
  registerOn,
  admin,
  office,
}: {
  queue: CaseListResponse;
  register: PilotTimingsOverview | null;
  registerOn: boolean;
  admin: boolean;
  office: string;
}) {
  const actions = weeklyActions({ queue, register, registerOn, admin, office });
  return (
    <section aria-labelledby="actions-title">
      <h2 id="actions-title" className="text-lg font-semibold">
        Cosa fare adesso
      </h2>
      {actions.length === 0 ? (
        <p className="mt-3 flex items-center gap-2 text-sm text-ink-2">
          <Check className="size-4 text-ok" aria-hidden />
          Niente di urgente: nessuna attesa lunga e nessuna pratica pronta da chiudere.
        </p>
      ) : (
        <ol className={cn(PANEL, "mt-3 divide-y divide-line overflow-hidden")}>
          {actions.map((action) => (
            <li key={action.key}>
              <Link
                href={action.href as Route}
                className="group flex min-h-16 items-center gap-4 px-4 py-3 transition-colors duration-100 hover:bg-sunk/60 focus-visible:ring-2 focus-visible:ring-stamp focus-visible:outline-none focus-visible:ring-inset sm:px-5"
              >
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold text-ink">
                    {action.title}
                    {action.tag && <Pill tone="warn">{action.tag}</Pill>}
                  </span>
                  <span className="mt-0.5 block text-sm text-ink-2">{action.body}</span>
                </span>
                <ArrowRight
                  className="rtl-flip size-4 shrink-0 text-ink-3 transition-transform duration-150 ease-(--ease-out) group-hover:translate-x-0.5"
                  aria-hidden
                />
              </Link>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** Kinds of practice and the citizens' languages: who used Avanti in the period. */
function WhoPanel({ metrics }: { metrics: Metrics }) {
  return (
    <section aria-labelledby="who-title" className={cn(PANEL, "p-5")}>
      <PanelTitle id="who-title">Per pratica e lingua</PanelTitle>
      <Breakdown
        title="Tipo di pratica"
        rows={metrics.byPractice.map((row) => ({
          key: row.practiceId,
          label: PRACTICE_SHORT[row.practiceId],
          value: row.count,
        }))}
      />
      <Breakdown
        title="Lingua del cittadino"
        rows={metrics.byLanguage.map((row) => ({
          key: row.language,
          label: LANGUAGE_IT[row.language],
          value: row.count,
        }))}
      />
    </section>
  );
}

const LIST_CAP = 5;

function Breakdown({
  title,
  rows,
}: {
  title: string;
  rows: { key: string; label: string; value: number }[];
}) {
  const all = [...rows].sort((a, b) => b.value - a.value);
  // Five rows and the rest summed in one, so the panel stays level with the chart beside it.
  const rest = all.slice(LIST_CAP);
  const sorted =
    rest.length > 1
      ? [
          ...all.slice(0, LIST_CAP),
          {
            key: "rest",
            label: `Altre ${rest.length}: ${rest.map((r) => r.label.toLowerCase()).join(", ")}`,
            value: rest.reduce((sum, r) => sum + r.value, 0),
          },
        ]
      : all;
  const max = Math.max(1, ...all.map((r) => r.value));
  return (
    <div className="mt-4">
      <h3 className="text-[0.8125rem] text-ink-3">{title}</h3>
      {sorted.length === 0 ? (
        <p className="mt-2 text-sm text-ink-3">Nessuna pratica nel periodo.</p>
      ) : (
        <ul className="mt-1.5 grid">
          {sorted.map((row, i) => (
            <li key={row.key} className="grid gap-1.5 py-1.5">
              <span className="flex items-baseline justify-between gap-3 text-sm">
                <span className="truncate text-ink-2" title={row.label}>
                  {row.label}
                </span>
                <span className="tabular font-semibold">{numbers.format(row.value)}</span>
              </span>
              {/* Thin and grey, the top one in ink: «most first» is seen, not only read. */}
              <span aria-hidden className="h-0.5">
                {row.key !== "rest" && (
                  <span
                    className={cn(
                      "block h-full origin-left rounded-full",
                      i === 0 ? "bg-ink" : "bg-line-strong",
                    )}
                    style={{ transform: `scaleX(${Math.min(1, row.value / max)})` }}
                  />
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
