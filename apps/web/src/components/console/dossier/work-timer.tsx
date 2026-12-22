"use client";

import { Pause, Play, X } from "lucide-react";
import { useEffect, useId, useReducer, useRef, useState, type FormEvent } from "react";
import type { CaseDossier, CaseTiming } from "@avanti/contracts";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { apiFetch, ApiRequestError } from "@/lib/api";
import { useOperator } from "@/lib/console/operator-context";
import { updateCached, useResource } from "@/lib/console/use-resource";
import {
  countedMinutes,
  IDLE_TIMER,
  pendingSeconds,
  workTimer,
  type WorkTimer as Timer,
} from "@/lib/console/work-timer";
import { cn } from "@/lib/cn";
import { MissingGroups, type MissingGroup } from "../first-visit";

const FLUSH_MS = 60_000;
/** Moving the pointer is one action, not a hundred. */
const ACTIVITY_EVERY_MS = 2_000;
/** The API takes at most two hours at a time. */
const MAX_SECONDS = 7_200;
/** Started once, it goes on from dossier to dossier until paused; a new tab starts without it. */
const RUNNING = "avanti:cronometro";
const CHANNEL = "avanti:cronometro";

const wasRunning = () => {
  try {
    return sessionStorage.getItem(RUNNING) === "1";
  } catch {
    return false;
  }
};
const remember = (running: boolean) => {
  try {
    if (running) sessionStorage.setItem(RUNNING, "1");
    else sessionStorage.removeItem(RUNNING);
  } catch {
    // Without storage the timer still works, one dossier at a time.
  }
};

/**
 * The pilot's stopwatch and its closing question, in one place of the dossier. It exists only
 * if the CAF turned the register on. The operator starts it; it stops by itself when nobody is
 * working (lib/console/work-timer.ts), and only a total number of seconds ever leaves the page.
 */
export function WorkTimer({ dossier }: { dossier: CaseDossier }) {
  const operator = useOperator();
  return operator.pilotTimings ? <CaseTimer key={dossier.id} dossier={dossier} /> : null;
}

function CaseTimer({ dossier }: { dossier: CaseDossier }) {
  const path = `/api/cases/${encodeURIComponent(dossier.id)}/timing`;
  const timing = useResource<CaseTiming>(path);
  const closed = dossier.status === "closed";
  const { timer, start, pause, keepGap, dropGap, correct } = useWorkTimer(
    path,
    !closed,
    timing.data?.seconds,
  );
  // Closed while on screen: the question comes to the operator. Opened already closed: it
  // waits in the header, for whoever wants to answer it later.
  const [justClosed, setJustClosed] = useState(false);
  const [wasClosed, setWasClosed] = useState(closed);
  if (wasClosed !== closed) {
    setWasClosed(closed);
    setJustClosed(closed);
  }
  const [answered, setAnswered] = useState(false);
  const [done, setDone] = useState(false);
  const [editing, setEditing] = useState(false);
  const minutes = countedMinutes(timer);

  if (!timing.data) return null;
  // A colleague's case: this page counts what is done here, but not what they did.
  const { visible, final } = timing.data;
  // Its month is in the report: nothing it says there changes any more, reopened or not.
  if (final) return null;
  const dialog = (
    <TimeDialog
      open={editing}
      onOpenChange={setEditing}
      minutes={minutes}
      onSave={async (value) => {
        await correct(value);
        setEditing(false);
      }}
    />
  );
  if (closed) {
    if (done || (timing.data.completeAtFirst !== null && !answered)) return null;
    return (
      <>
        <FirstVisit
          key={justClosed ? "slip" : "line"}
          path={path}
          floating={justClosed}
          answered={answered}
          onAnswered={() => setAnswered(true)}
          onDismiss={() => {
            setJustClosed(false);
            setDone(answered);
          }}
          minutes={minutes}
          onEdit={visible ? () => setEditing(true) : null}
        />
        {dialog}
      </>
    );
  }
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-1 gap-y-1 text-[0.8125rem] text-ink-3">
      <button
        type="button"
        onClick={timer.running ? pause : start}
        className={cn(
          "-ms-2 inline-flex min-h-11 items-center gap-2 rounded-sm px-2 font-semibold transition-[background-color,transform] duration-150 ease-(--ease-out) hover:bg-sunk active:scale-[0.98] lg:min-h-8",
          "focus-visible:ring-2 focus-visible:ring-stamp focus-visible:outline-none",
          timer.running ? "text-ink" : "text-stamp",
        )}
      >
        {timer.running ? (
          <Pause className="size-3.5 fill-current" aria-hidden />
        ) : (
          <Play className="size-3.5 fill-current" aria-hidden />
        )}
        {timer.running ? "Metti in pausa" : minutes > 0 ? "Riprendi il tempo" : "Conta il tempo"}
      </button>
      {(timer.running || minutes > 0) && (
        <span className="tabular">
          {minutes < 1 ? "meno di 1 min" : `${minutes} min`} di lavoro
          {!visible && " aggiunti da te"}
          {!timer.running && ", in pausa"}
        </span>
      )}
      {visible && (
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="inline-flex min-h-11 items-center rounded-sm px-2 text-ink-2 underline underline-offset-2 hover:text-ink focus-visible:ring-2 focus-visible:ring-stamp focus-visible:outline-none lg:min-h-8"
        >
          {minutes > 0 ? "Correggi" : "Scrivi i minuti"}
        </button>
      )}
      {/* Polite and rare: only when a long silence was left out. */}
      <span role="status" className="contents">
        {timer.gapMs !== null && (
          <span className="console-arrive flex flex-wrap items-center gap-1 rounded-sm bg-sunk ps-3 text-ink-2">
            {Math.round(timer.gapMs / 60_000)} min senza attività non contati.
            <Button variant="ghost" size="sm" className="max-lg:min-h-11" onClick={keepGap}>
              Erano lavoro, contali
            </Button>
            <button
              type="button"
              aria-label="Non contarli"
              onClick={dropGap}
              className="grid size-11 place-items-center rounded-sm hover:bg-folder focus-visible:ring-2 focus-visible:ring-stamp focus-visible:outline-none lg:size-8"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          </span>
        )}
      </span>
      {dialog}
    </div>
  );
}

/** Wires the pure timer to the page: actions, tab visibility, the other tabs, the saves. */
function useWorkTimer(path: string, open: boolean, loadedSeconds: number | null | undefined) {
  const [timer, dispatch] = useReducer(workTimer, IDLE_TIMER);
  const latest = useRef<Timer>(timer);
  useEffect(() => {
    latest.current = timer;
  }, [timer]);

  // The stored total, once: afterwards this page adds to it.
  const loaded = useRef(false);
  useEffect(() => {
    if (loadedSeconds === undefined || loaded.current) return;
    loaded.current = true;
    dispatch({ type: "loaded", seconds: loadedSeconds ?? 0 });
  }, [loadedSeconds]);

  // The cached copy follows this page: a dossier opened again starts from the right total.
  const cache = (change: (seconds: number) => number) =>
    updateCached<CaseTiming>(path, (stored) => ({
      ...stored,
      seconds: Math.max(0, change(stored.seconds ?? 0)),
    }));
  const flush = useRef((keepalive: boolean) => {
    const seconds = Math.min(MAX_SECONDS, pendingSeconds(latest.current));
    if (seconds < 1) return;
    dispatch({ type: "sent", seconds });
    // The state updates a render later; a second flush in between must not send it again.
    latest.current = workTimer(latest.current, { type: "sent", seconds });
    cache((total) => total + seconds);
    apiFetch(path, { method: "POST", body: { seconds }, keepalive }).catch((error: unknown) => {
      cache((total) => total - seconds);
      // 404 and 409: the case is gone or the register was turned off. Nothing to retry.
      if (error instanceof ApiRequestError && [404, 409].includes(error.status)) return;
      dispatch({ type: "failed", seconds });
    });
  });

  const channel = useRef<BroadcastChannel | null>(null);
  const running = timer.running;
  useEffect(() => {
    if (!running) return;
    const now = () => Date.now();
    const act = (type: "activity" | "hidden" | "elsewhere") => {
      const event = { type, at: now() };
      latest.current = workTimer(latest.current, event);
      dispatch(event);
    };
    let seen = 0;
    const onActivity = () => {
      if (now() - seen < ACTIVITY_EVERY_MS) return;
      seen = now();
      act("activity");
    };
    const claim = () => channel.current?.postMessage("qui");
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        act("hidden");
        flush.current(true);
      } else {
        claim();
        act("activity");
      }
    };
    if ("BroadcastChannel" in window) {
      channel.current = new BroadcastChannel(CHANNEL);
      channel.current.onmessage = () => act("elsewhere");
    }
    claim();
    const events = ["pointerdown", "pointermove", "keydown", "wheel", "scroll"] as const;
    const options = { passive: true, capture: true };
    for (const name of events) window.addEventListener(name, onActivity, options);
    document.addEventListener("visibilitychange", onVisibility);
    const id = window.setInterval(() => flush.current(false), FLUSH_MS);
    return () => {
      for (const name of events) window.removeEventListener(name, onActivity, options);
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearInterval(id);
      channel.current?.close();
      channel.current = null;
    };
  }, [running]);

  const stop = useRef(() => {
    const event = { type: "pause", at: Date.now() } as const;
    latest.current = workTimer(latest.current, event);
    dispatch(event);
    flush.current(true);
  });
  // A dossier opened while the timer runs goes on counting; closing the case ends its time.
  useEffect(() => {
    if (!open) return stop.current();
    if (wasRunning()) dispatch({ type: "start", at: Date.now() });
  }, [open]);
  // Leaving the dossier: what was counted goes with it, and the next one starts by itself.
  useEffect(() => {
    const end = stop.current;
    const onHide = () => flush.current(true);
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      end();
    };
  }, []);

  return {
    timer,
    start: () => {
      remember(true);
      dispatch({ type: "start", at: Date.now() });
    },
    pause: () => {
      remember(false);
      stop.current();
    },
    keepGap: () => dispatch({ type: "keepGap" }),
    dropGap: () => dispatch({ type: "dropGap" }),
    /** Replaces the whole time of the case; null takes the case out of the measurement. */
    correct: async (minutes: number | null) => {
      await apiFetch(path, { method: "PUT", body: { minutes } });
      cache(() => (minutes ?? 0) * 60);
      const event = { type: "corrected", seconds: (minutes ?? 0) * 60 } as const;
      latest.current = workTimer(latest.current, event);
      dispatch(event);
    },
  };
}

function TimeDialog({
  open,
  onOpenChange,
  minutes,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  minutes: number;
  onSave: (minutes: number | null) => Promise<void>;
}) {
  const id = useId();
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const save = async (value: number | null) => {
    setSaving(true);
    setError(null);
    try {
      await onSave(value);
    } catch (failure) {
      setError(failure instanceof ApiRequestError ? failure.message : "Non salvato. Riprova.");
    } finally {
      setSaving(false);
    }
  };
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = String(new FormData(event.currentTarget).get("minutes") ?? "").trim();
    const value = Number(text);
    if (!/^\d{1,3}$/.test(text) || value < 1 || value > 600)
      return setError("Scrivi i minuti, da 1 a 600.");
    void save(value);
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setError(null);
        onOpenChange(next);
      }}
      title="Minuti di lavoro sulla pratica"
      description="Il totale: controllo, richieste al cittadino e copia nel gestionale."
    >
      <form onSubmit={onSubmit} noValidate className="grid gap-4">
        <div>
          <label htmlFor={id} className="block text-sm font-semibold">
            Minuti
          </label>
          <Input
            id={id}
            name="minutes"
            inputMode="numeric"
            autoComplete="off"
            autoFocus
            maxLength={3}
            defaultValue={minutes || ""}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : `${id}-hint`}
            className="tabular mt-1.5 max-w-32"
          />
          {error && (
            <p id={`${id}-error`} role="alert" className="mt-1.5 text-sm font-medium text-danger">
              {error}
            </p>
          )}
        </div>
        <p id={`${id}-hint`} className="text-sm text-ink-2">
          Il cronometro conta gli intervalli fino a 5 minuti fra due azioni in questa pagina, e fino
          a 15 quando lavori in un’altra finestra. Il tempo va nella mediana dello sportello: non
          c’è scritto chi ha lavorato, né quando.
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          {minutes > 0 && (
            <Button
              variant="ghost"
              className="me-auto"
              disabled={saving}
              onClick={() => void save(null)}
              type="button"
            >
              Non contare questa pratica
            </Button>
          )}
          <Button type="submit" loading={saving}>
            Salva
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** «Did they have everything?»: one tap, never required, never in the way of the next case. */
function FirstVisit({
  path,
  floating,
  answered,
  onAnswered,
  onDismiss,
  minutes,
  onEdit,
}: {
  path: string;
  floating: boolean;
  answered: boolean;
  onAnswered: () => void;
  onDismiss: () => void;
  minutes: number;
  onEdit: (() => void) | null;
}) {
  const titleId = useId();
  const [incomplete, setIncomplete] = useState(false);
  const [missing, setMissing] = useState<MissingGroup[]>([]);
  const [saving, setSaving] = useState<"yes" | "no" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const thanks = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (answered) thanks.current?.focus({ preventScroll: true });
  }, [answered]);
  const answer = async (completeAtFirst: boolean) => {
    setSaving(completeAtFirst ? "yes" : "no");
    setError(null);
    try {
      await apiFetch(path.replace(/\/timing$/, "/first-visit"), {
        method: "PUT",
        body: { completeAtFirst, missing: completeAtFirst ? [] : missing },
      });
      updateCached<CaseTiming>(path, (timing) => ({ ...timing, completeAtFirst }));
      onAnswered();
    } catch (failure) {
      setError(failure instanceof ApiRequestError ? failure.message : "Non salvato. Riprova.");
    } finally {
      setSaving(null);
    }
  };
  return (
    <section
      aria-labelledby={titleId}
      className={cn(
        "wrap-break-word",
        floating
          ? "console-arrive fixed inset-x-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-20 rounded-lg border border-line bg-surface p-4 shadow-float sm:start-auto sm:end-6 sm:w-[26rem] lg:bottom-6"
          : "mt-3 max-w-xl rounded-md border border-line p-4",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <h2 id={titleId} className="text-base font-semibold text-balance">
          Al primo appuntamento aveva tutto?
        </h2>
        {floating && (
          <button
            type="button"
            aria-label="Chiudi senza rispondere"
            onClick={onDismiss}
            className="-m-3 grid size-11 shrink-0 place-items-center rounded-sm text-ink-3 hover:bg-sunk hover:text-ink focus-visible:ring-2 focus-visible:ring-stamp focus-visible:outline-none"
          >
            <X className="size-4" aria-hidden />
          </button>
        )}
      </div>
      {answered ? (
        <p
          ref={thanks}
          tabIndex={-1}
          role="status"
          className="mt-2 text-sm text-ink-2 outline-none"
        >
          Risposta salvata.
        </p>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="touch"
              className="lg:min-h-9"
              loading={saving === "yes"}
              disabled={saving !== null && saving !== "yes"}
              onClick={() => void answer(true)}
            >
              Sì
            </Button>
            <Button
              variant="secondary"
              size="touch"
              className={cn("lg:min-h-9", incomplete && "bg-sunk")}
              aria-expanded={incomplete}
              onClick={() => setIncomplete((open) => !open)}
            >
              No, mancava…
            </Button>
          </div>
          {incomplete && (
            <div className="console-arrive mt-4">
              <MissingGroups value={missing} onChange={setMissing} />
              <Button
                size="touch"
                className="mt-4 lg:min-h-9"
                loading={saving === "no"}
                onClick={() => void answer(false)}
              >
                Salva la risposta
              </Button>
            </div>
          )}
          {error && (
            <Notice tone="danger" className="mt-3">
              {error}
            </Notice>
          )}
        </>
      )}
      {floating && (
        <p className="mt-3 border-t border-line pt-2 text-[0.8125rem] text-ink-3">
          {minutes > 0 ? (
            <>
              Tempo contato: <span className="tabular text-ink-2">{minutes} min</span>
            </>
          ) : (
            "Nessun tempo contato"
          )}
          {onEdit && (
            <button
              type="button"
              onClick={onEdit}
              className="ms-1 inline-flex min-h-11 items-center rounded-sm px-1 font-semibold text-stamp hover:underline focus-visible:ring-2 focus-visible:ring-stamp focus-visible:outline-none lg:min-h-8"
            >
              {minutes > 0 ? "Correggi" : "Scrivi i minuti"}
            </button>
          )}
        </p>
      )}
    </section>
  );
}
