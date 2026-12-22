/**
 * The active-work timer of a dossier, without a clock or a browser: every event carries its own
 * time. It adds up the intervals between one action and the next, so a phone call or a coffee
 * is not work, and nothing about the actions themselves is kept or sent: only the total.
 */
export const VISIBLE_LIMIT_MS = 5 * 60_000;
/** With the tab hidden the operator may be copying into the CAF's software: that is work too. */
export const HIDDEN_LIMIT_MS = 15 * 60_000;
/** Past two hours it was a break, not a pause worth offering back. */
export const OFFER_LIMIT_MS = 2 * 60 * 60_000;

export type WorkTimer = {
  running: boolean;
  /** Last action seen; null while paused, or while another tab is the one counting. */
  last: number | null;
  /** The tab was hidden at some point since `last`. */
  hidden: boolean;
  /** Counted and not sent yet. */
  pendingMs: number;
  /** Already in the case's total, on the server or on its way. */
  savedSeconds: number;
  /** A silence too long to count by itself, offered to the operator. */
  gapMs: number | null;
};
export type WorkTimerEvent =
  | { type: "loaded"; seconds: number }
  | { type: "start" | "pause" | "activity" | "hidden" | "elsewhere"; at: number }
  | { type: "keepGap" | "dropGap" }
  | { type: "sent" | "failed"; seconds: number }
  | { type: "corrected"; seconds: number };

export const IDLE_TIMER: WorkTimer = {
  running: false,
  last: null,
  hidden: false,
  pendingMs: 0,
  savedSeconds: 0,
  gapMs: null,
};

/** Closes the interval that ends now: counted if short enough, otherwise offered. */
function advance(timer: WorkTimer, at: number): WorkTimer {
  if (timer.last === null) return timer;
  const silence = Math.max(0, at - timer.last);
  if (silence <= (timer.hidden ? HIDDEN_LIMIT_MS : VISIBLE_LIMIT_MS))
    return { ...timer, pendingMs: timer.pendingMs + silence };
  return { ...timer, gapMs: silence <= OFFER_LIMIT_MS ? silence : null };
}

export function workTimer(timer: WorkTimer, event: WorkTimerEvent): WorkTimer {
  switch (event.type) {
    case "loaded":
      return { ...timer, savedSeconds: timer.savedSeconds + event.seconds };
    case "start":
      return timer.running
        ? timer
        : { ...timer, running: true, last: event.at, hidden: false, gapMs: null };
    case "pause":
      return timer.running
        ? { ...advance(timer, event.at), running: false, last: null, hidden: false }
        : timer;
    case "activity":
      return timer.running ? { ...advance(timer, event.at), last: event.at, hidden: false } : timer;
    case "hidden":
      return timer.running && timer.last !== null
        ? { ...advance(timer, event.at), last: event.at, hidden: true }
        : timer;
    // Another tab is being used now: the time from here on is that tab's, never counted twice.
    case "elsewhere":
      return timer.running ? { ...advance(timer, event.at), last: null, hidden: false } : timer;
    case "keepGap":
      return { ...timer, pendingMs: timer.pendingMs + (timer.gapMs ?? 0), gapMs: null };
    case "dropGap":
      return { ...timer, gapMs: null };
    case "sent":
      return {
        ...timer,
        pendingMs: Math.max(0, timer.pendingMs - event.seconds * 1000),
        savedSeconds: timer.savedSeconds + event.seconds,
      };
    case "failed":
      return {
        ...timer,
        pendingMs: timer.pendingMs + event.seconds * 1000,
        savedSeconds: Math.max(0, timer.savedSeconds - event.seconds),
      };
    case "corrected":
      return { ...timer, pendingMs: 0, savedSeconds: event.seconds, gapMs: null };
  }
}

export const pendingSeconds = (timer: WorkTimer) => Math.floor(timer.pendingMs / 1000);
export const countedMinutes = (timer: WorkTimer) =>
  Math.floor((timer.savedSeconds + timer.pendingMs / 1000) / 60);
