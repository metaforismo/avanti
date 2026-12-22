"use client";

import { Play, Square, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import type {
  CreateUsualCaseRequest,
  PatchSettingsRequest,
  PilotTimingsOverview,
  PracticeId,
  UsualCase,
} from "@avanti/contracts";
import { PILOT_CODE_PATTERN, PILOT_MAX_MINUTES, PRACTICE_IDS } from "@avanti/contracts/constants";
import { MissingGroups, type MissingGroup } from "@/components/console/first-visit";
import { PerformanceTabs } from "@/components/console/performance-tabs";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Select } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { PageContainer, PageHeader } from "@/components/ui/page-header";
import { PANEL } from "@/components/ui/panel";
import { ProgressBar } from "@/components/ui/progress";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Skeleton } from "@/components/ui/skeleton";
import { apiFetch, ApiRequestError } from "@/lib/api";
import { MISSING_GROUP_IT, PRACTICE_SHORT } from "@/lib/console/labels";
import { useOperator, useReloadOperator } from "@/lib/console/operator-context";
import { stopwatchMinutes } from "@/lib/console/stopwatch";
import { useResource } from "@/lib/console/use-resource";
import { cn } from "@/lib/cn";
import { focusFirstError } from "@/lib/validation";

const weekLabel = new Intl.DateTimeFormat("it-IT", {
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});
const week = (monday: string) => weekLabel.format(new Date(`${monday}T00:00:00Z`));
const failure = (error: unknown) =>
  error instanceof ApiRequestError ? error.message : "Operazione non riuscita. Riprova.";

export default function TimingsPage() {
  const operator = useOperator();
  return (
    <PageContainer width="wide">
      <PerformanceTabs />
      <PageHeader
        title="Registro dei tempi"
        lead="Quanto lavoro chiede una pratica, con Avanti e senza. Nessun dato dei cittadini, nessun nome di operatore."
      />
      <div className="mt-6 max-w-5xl">{operator.pilotTimings ? <Register /> : <RegisterOff />}</div>
    </PageContainer>
  );
}

/** Off by default: the page says what turning it on means, and who can. */
function RegisterOff() {
  const admin = useOperator().role === "admin";
  const reload = useReloadOperator();
  const [asking, setAsking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const turnOn = async () => {
    setSaving(true);
    setError(null);
    try {
      await apiFetch("/api/settings", {
        method: "PATCH",
        body: {
          pilotTimings: true,
          expected: { pilotTimings: false },
        } satisfies PatchSettingsRequest,
      });
      reload();
      setAsking(false);
    } catch (reason) {
      setError(failure(reason));
    } finally {
      setSaving(false);
    }
  };
  return (
    <>
      <section aria-labelledby="off-title" className={cn(PANEL, "p-5 sm:p-6")}>
        <h2 id="off-title" className="text-lg font-semibold">
          Il registro è spento
        </h2>
        <p className="mt-2 max-w-2xl text-ink-2">
          Serve al pilota: due soglie su tre, minuti risparmiati e pratiche complete al primo
          appuntamento, si decidono solo con questi casi. Finché è spento il fascicolo non ha un
          cronometro e non si registra nulla.
        </p>
        {admin ? (
          <Button className="mt-5" onClick={() => setAsking(true)}>
            Accendi il registro
          </Button>
        ) : (
          <p className="mt-4 text-sm text-ink-3">Lo accende un amministratore del CAF.</p>
        )}
      </section>
      <Recorded className="mt-6" />
      <Dialog
        open={asking}
        onOpenChange={setAsking}
        title="Accendere il registro dei tempi?"
        description="Vale per tutto il CAF. Si spegne quando volete, dalle impostazioni."
      >
        <ul className="grid list-disc gap-2 ps-5 text-body-sm text-ink-2">
          <li>Ogni operatore vedrà un cronometro nel fascicolo e una domanda alla chiusura.</li>
          <li>Prima di accenderlo spiegate agli operatori che cosa registra e a che cosa serve.</li>
          <li>
            Misurare il lavoro può richiedere un accordo sindacale o un’autorizzazione (art. 4 dello
            Statuto dei lavoratori): sentite il vostro consulente del lavoro.
          </li>
        </ul>
        {error && (
          <Notice tone="danger" className="mt-4">
            {error}
          </Notice>
        )}
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <Button variant="secondary" disabled={saving} onClick={() => setAsking(false)}>
            Annulla
          </Button>
          <Button loading={saving} onClick={() => void turnOn()}>
            Accendi
          </Button>
        </div>
      </Dialog>
    </>
  );
}

function Register() {
  const overview = useResource<PilotTimingsOverview>("/api/pilot-timings");
  const data = overview.data;
  if (overview.status === "error" && !data)
    return (
      <Notice
        tone="danger"
        size="page"
        title="Registro non disponibile."
        action={
          <Button variant="secondary" onClick={() => void overview.reload()}>
            Riprova
          </Button>
        }
      >
        {overview.error.message}
      </Notice>
    );
  if (!data)
    return (
      <div className="grid gap-6">
        <p role="status" className="sr-only">
          Caricamento del registro
        </p>
        <Skeleton className="h-36 rounded-md" />
        <Skeleton className="h-96 rounded-md" />
      </div>
    );
  return (
    <div className="grid gap-8">
      <Progress data={data} />
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-10">
        <UsualCaseForm onAdded={() => overview.reload()} />
        <Recent data={data} onRemoved={() => overview.reload()} />
      </div>
      <Recorded />
    </div>
  );
}

/** How far each side is from a comparison: the only reason to be on this page. */
function Progress({ data }: { data: PilotTimingsOverview }) {
  const { minimumSample: minimum, avanti, abituale } = data;
  const missing = [
    avanti.timed < minimum && `${minimum - avanti.timed} con Avanti`,
    abituale.timed < minimum && `${minimum - abituale.timed} del percorso abituale`,
  ].filter(Boolean);
  const paths = [
    {
      name: "Con Avanti",
      timed: avanti.timed,
      note: `${avanti.answered} con la risposta sul primo appuntamento${
        avanti.untimed ? `, ${avanti.untimed} senza tempo` : ""
      }`,
    },
    {
      name: "Percorso abituale",
      timed: abituale.timed,
      note: `${abituale.answered} con la risposta sul primo appuntamento`,
    },
  ];
  return (
    <section aria-labelledby="progress-title">
      <h2 id="progress-title" className="text-xl leading-snug font-semibold text-balance">
        {missing.length
          ? `Per un confronto mancano ${missing.join(" e ")}.`
          : "I casi bastano per il confronto."}
      </h2>
      <div
        className={cn(PANEL, "mt-4 grid divide-line max-sm:divide-y sm:grid-cols-2 sm:divide-x")}
      >
        {paths.map((path) => (
          <div key={path.name} className="p-4 sm:p-5">
            <p className="flex items-baseline justify-between gap-3">
              <span className="text-sm font-semibold">{path.name}</span>
              <span className="text-sm text-ink-3">
                <span className="tabular text-xl font-semibold text-ink">{path.timed}</span>
                {path.timed < minimum ? ` di ${minimum}` : `, minimo ${minimum}`}
              </span>
            </p>
            <ProgressBar
              className="mt-3"
              label={`${path.name}: casi con il tempo`}
              value={(path.timed / minimum) * 100}
              tone={path.timed >= minimum ? "ok" : "stamp"}
            />
            <p className="mt-2 text-[0.8125rem] leading-snug text-ink-3">{path.note}</p>
          </div>
        ))}
      </div>
      <p className="mt-2 text-[0.8125rem] text-ink-3">
        Solo {PRACTICE_SHORT[data.practiceId]}, dal {week(data.since)}. Mediane e soglie sono nel{" "}
        <ReportLink />: ogni mese vi entra intero, due settimane dopo la fine, e poi non cambia più.
      </p>
    </section>
  );
}
function ReportLink() {
  return useOperator().role === "admin" ? (
    <Link href="/console/rapporto" className="text-stamp underline underline-offset-2">
      rapporto del pilota
    </Link>
  ) : (
    <>rapporto del pilota, che apre un amministratore</>
  );
}

const STARTED = "avanti:cronometro-abituale";

/** Survives a reload and the visits to other pages: the case is being worked elsewhere. */
function useStopwatch() {
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  useEffect(() => {
    const id = window.setTimeout(() => {
      const stored = Number(localStorage.getItem(STARTED));
      if (!stored) return;
      if (stopwatchMinutes(stored, Date.now()) === null) localStorage.removeItem(STARTED);
      else {
        setStartedAt(stored);
        setNow(Date.now());
      }
    }, 0);
    return () => window.clearTimeout(id);
  }, []);
  useEffect(() => {
    if (startedAt === null) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [startedAt]);
  return {
    running: startedAt !== null,
    seconds: startedAt === null ? 0 : Math.max(0, Math.floor((now - startedAt) / 1000)),
    start: () => {
      const at = Date.now();
      localStorage.setItem(STARTED, String(at));
      setNow(at);
      setStartedAt(at);
    },
    stop: () => {
      const minutes = startedAt === null ? null : stopwatchMinutes(startedAt, Date.now());
      localStorage.removeItem(STARTED);
      setStartedAt(null);
      return minutes;
    },
  };
}
const clock = (seconds: number) =>
  [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");

type Errors = Partial<Record<"minutes" | "code", string>>;
const ANSWERS = [
  { value: "si", label: "Sì" },
  { value: "no", label: "No" },
  { value: "", label: "Non so" },
] as const;
const WEEKS = [
  { value: "0", label: "Questa" },
  { value: "1", label: "Scorsa" },
] as const;

function UsualCaseForm({ onAdded }: { onAdded: () => void }) {
  const operator = useOperator();
  const watch = useStopwatch();
  const minutesField = useRef<HTMLInputElement>(null);
  const [timed, setTimed] = useState(false);
  const [answer, setAnswer] = useState<"si" | "no" | "">("");
  const [missing, setMissing] = useState<MissingGroup[]>([]);
  const [weeksAgo, setWeeksAgo] = useState<"0" | "1">("0");
  const [errors, setErrors] = useState<Errors>({});
  const [failed, setFailed] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);

  const stop = () => {
    const minutes = watch.stop();
    if (!minutesField.current) return;
    if (minutes === null) {
      setErrors({ minutes: "Il cronometro è rimasto acceso troppo: scrivi tu i minuti." });
    } else {
      minutesField.current.value = String(minutes);
      setTimed(true);
      setErrors({});
    }
    minutesField.current.focus();
  };

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const text = String(fields.get("minutes") ?? "").trim();
    const code = String(fields.get("code") ?? "")
      .trim()
      .toUpperCase();
    const minutes = Number(text);
    const next: Errors = {};
    if (!/^\d{1,3}$/.test(text) || minutes < 1 || minutes > PILOT_MAX_MINUTES)
      next.minutes = `Scrivi i minuti, da 1 a ${PILOT_MAX_MINUTES}.`;
    if (code && !PILOT_CODE_PATTERN.test(code))
      next.code = "Solo il vostro numero, come B-014: niente nomi né codici fiscali.";
    setErrors(next);
    setSaved(null);
    if (focusFirstError(form, next)) return;
    setSaving(true);
    setFailed(null);
    try {
      const created = await apiFetch<UsualCase>("/api/pilot-timings", {
        method: "POST",
        body: {
          officeId: String(fields.get("office")),
          practiceId: String(fields.get("practice")) as PracticeId,
          minutes,
          source: timed ? "timer" : "manual",
          completeAtFirst: answer === "" ? null : answer === "si",
          missing: answer === "no" ? missing : [],
          weeksAgo: weeksAgo === "1" ? 1 : 0,
          code: code || null,
        } satisfies CreateUsualCaseRequest,
      });
      // Office, practice and week stay: a morning of cases is typed one after the other.
      minutesField.current!.value = "";
      (form.elements.namedItem("code") as HTMLInputElement).value = "";
      setTimed(false);
      setAnswer("");
      setMissing([]);
      setSaved(`Aggiunto: ${PRACTICE_SHORT[created.practiceId]}, ${minutes} min.`);
      minutesField.current!.focus();
      onAdded();
    } catch (error) {
      if (error instanceof ApiRequestError && error.fields?.code)
        setErrors({ code: error.fields.code });
      else setFailed(failure(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="usual-title">
      <h2 id="usual-title" className="text-lg font-semibold">
        Aggiungi un caso senza Avanti
      </h2>
      <p className="mt-1 text-sm text-ink-3">
        Una pratica lavorata come sempre, dal primo documento alla copia nel gestionale.
      </p>
      <form onSubmit={onSubmit} noValidate className="mt-4 grid gap-5">
        <Row label="Minuti di lavoro" error={errors.minutes}>
          {(props) => (
            <div className="flex flex-wrap items-center gap-2">
              <Input
                {...props}
                ref={minutesField}
                name="minutes"
                inputMode="numeric"
                autoComplete="off"
                maxLength={3}
                className="tabular w-24"
                onChange={() => {
                  setTimed(false);
                  setErrors((current) => ({ ...current, minutes: undefined }));
                }}
              />
              {watch.running ? (
                <>
                  <Button type="button" variant="secondary" size="touch" onClick={stop}>
                    <Square className="size-3.5 fill-current" aria-hidden />
                    Ferma
                  </Button>
                  <span className="tabular text-sm font-semibold" aria-live="off">
                    {clock(watch.seconds)}
                  </span>
                </>
              ) : (
                <Button type="button" variant="ghost" size="touch" onClick={watch.start}>
                  <Play className="size-3.5 fill-current" aria-hidden />
                  Usa il cronometro
                </Button>
              )}
            </div>
          )}
        </Row>
        <div>
          <p id="answer-label" className="mb-1.5 text-sm font-semibold">
            Al primo appuntamento aveva tutto?
          </p>
          <SegmentedControl
            label="Al primo appuntamento aveva tutto?"
            value={answer}
            options={ANSWERS}
            onChange={setAnswer}
            className="max-sm:[&_button]:h-11"
          />
          {answer === "no" && (
            <MissingGroups className="console-arrive mt-3" value={missing} onChange={setMissing} />
          )}
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <Row label="Pratica">
            {(props) => (
              <Select {...props} name="practice" defaultValue="isee_ordinario">
                {PRACTICE_IDS.map((id) => (
                  <option key={id} value={id}>
                    {PRACTICE_SHORT[id]}
                  </option>
                ))}
              </Select>
            )}
          </Row>
          <Row label="Sportello">
            {(props) => (
              <Select {...props} name="office">
                {operator.offices.map((office) => (
                  <option key={office.id} value={office.id}>
                    {office.name}
                  </option>
                ))}
              </Select>
            )}
          </Row>
          <div>
            <p className="mb-1.5 text-sm font-semibold">Settimana</p>
            <SegmentedControl
              label="Settimana"
              value={weeksAgo}
              options={WEEKS}
              onChange={setWeeksAgo}
              className="max-sm:[&_button]:h-11"
            />
          </div>
          <Row
            label="Vostro numero, facoltativo"
            hint="Come B-014, per ritrovare la riga. Mai un nome."
            error={errors.code}
          >
            {(props) => (
              <Input
                {...props}
                name="code"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={16}
                onChange={() => setErrors((current) => ({ ...current, code: undefined }))}
              />
            )}
          </Row>
        </div>
        {failed && <Notice tone="danger">{failed}</Notice>}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" size="touch" loading={saving}>
            Aggiungi il caso
          </Button>
          <p role="status" className="text-sm font-medium text-ok">
            {saved}
          </p>
        </div>
      </form>
    </section>
  );
}

function Row({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: (props: {
    id: string;
    "aria-invalid"?: true;
    "aria-describedby"?: string;
  }) => ReactNode;
}) {
  const id = useId();
  const note = error ?? hint;
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold">
        {label}
      </label>
      {children({
        id,
        "aria-invalid": error ? true : undefined,
        "aria-describedby": note ? `${id}-note` : undefined,
      })}
      {note && (
        <p
          id={`${id}-note`}
          role={error ? "alert" : undefined}
          className={cn(
            "mt-1.5 text-[0.8125rem] leading-snug",
            error ? "font-medium text-danger" : "text-ink-3",
          )}
        >
          {note}
        </p>
      )}
    </div>
  );
}

/** Enough to see the row just written and find a recent slip. */
const RECENT_SHOWN = 8;

function Recent({ data, onRemoved }: { data: PilotTimingsOverview; onRemoved: () => void }) {
  const { offices } = useOperator();
  const title = useRef<HTMLHeadingElement>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const shown = all ? data.recent : data.recent.slice(0, RECENT_SHOWN);
  const remove = async (row: UsualCase) => {
    setRemoving(row.id);
    setError(null);
    try {
      await apiFetch(`/api/pilot-timings/${encodeURIComponent(row.id)}`, { method: "DELETE" });
      // The row and its button go away: the keyboard goes on from the list.
      title.current?.focus();
      onRemoved();
    } catch (reason) {
      setError(failure(reason));
    } finally {
      setRemoving(null);
    }
  };
  return (
    <section aria-labelledby="recent-title">
      <h2
        ref={title}
        tabIndex={-1}
        id="recent-title"
        className="text-lg font-semibold outline-none"
      >
        Ultimi casi senza Avanti
      </h2>
      <p className="mt-1 text-sm text-ink-3">
        Un errore? Togli la riga e riscrivila. I minuti di un caso non si rileggono, e un mese già
        nel rapporto non si tocca.
      </p>
      {error && (
        <Notice tone="danger" className="mt-3">
          {error}
        </Notice>
      )}
      {data.recent.length === 0 ? (
        <p className="mt-4 rounded-md border border-dashed border-line-strong p-5 text-sm text-ink-2">
          Ancora nessuno. Il primo richiede meno di un minuto: durata, risposta e basta.
        </p>
      ) : (
        <ul className={cn(PANEL, "mt-4 divide-y divide-line")}>
          {shown.map((row) => (
            <li key={row.id} className="flex min-h-15 items-center gap-3 py-2 ps-4 pe-2">
              <div className="min-w-0 flex-1">
                <p className="text-sm">
                  <span className="font-semibold">{PRACTICE_SHORT[row.practiceId]}</span>
                  {row.code && (
                    <span className="font-mono text-[0.8125rem] text-ink-3" translate="no">
                      {" "}
                      {row.code}
                    </span>
                  )}
                </p>
                <p className="mt-0.5 text-[0.8125rem] leading-snug text-ink-3">
                  {row.completeAtFirst === null
                    ? "Senza risposta"
                    : row.completeAtFirst
                      ? "Aveva tutto"
                      : row.missing.length
                        ? `Mancava: ${row.missing.map((group) => MISSING_GROUP_IT[group].toLowerCase()).join(", ")}`
                        : "Mancava qualcosa"}
                  {" · "}settimana del {week(row.week)}
                  {offices.length > 1 &&
                    ` · ${offices.find((office) => office.id === row.officeId)?.name ?? "altro sportello"}`}
                </p>
              </div>
              {!row.published && (
                <Button
                  variant="ghost"
                  size="icon-lg"
                  aria-label={`Togli il caso ${row.code ?? `${PRACTICE_SHORT[row.practiceId]} della settimana del ${week(row.week)}`}`}
                  loading={removing === row.id}
                  onClick={() => void remove(row)}
                >
                  <Trash2 className="size-4" aria-hidden />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {data.recent.length > RECENT_SHOWN && (
        <Button
          variant="ghost"
          className="mt-2"
          aria-expanded={all}
          onClick={() => setAll((value) => !value)}
        >
          {all ? "Mostra solo i più recenti" : `Mostra gli ultimi ${data.recent.length}`}
        </Button>
      )}
    </section>
  );
}

/** What it holds and what it never does, in plain words: also what to tell the staff. */
function Recorded({ className }: { className?: string }) {
  return (
    <section
      aria-labelledby="recorded-title"
      className={cn("grid gap-x-10 gap-y-4 border-t border-line pt-6 sm:grid-cols-2", className)}
    >
      <h2 id="recorded-title" className="sr-only">
        Che cosa registra
      </h2>
      <div>
        <h3 className="text-sm font-semibold">Registra</h3>
        <ul className="mt-2 grid list-disc gap-1 ps-5 text-sm text-ink-2">
          <li>i minuti della pratica, un totale solo</li>
          <li>il percorso, il tipo di pratica, lo sportello e la settimana</li>
          <li>se al primo appuntamento c’era tutto e quali tipi di documento mancavano</li>
        </ul>
      </div>
      <div>
        <h3 className="text-sm font-semibold">Non registra</h3>
        <ul className="mt-2 grid list-disc gap-1 ps-5 text-sm text-ink-2">
          <li>chi ha lavorato, il giorno, l’ora, le pause</li>
          <li>nomi, codici fiscali o altri dati del cittadino</li>
          <li>classifiche o confronti fra operatori</li>
        </ul>
      </div>
      <p className="text-[0.8125rem] leading-snug text-ink-3 sm:col-span-2">
        Se in uno sportello lavora una persona sola, i numeri dello sportello sono i suoi: tenetene
        conto quando informate gli operatori.
      </p>
    </section>
  );
}
