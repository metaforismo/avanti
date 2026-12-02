import type { CaseListItem } from "@avanti/contracts";
import { queueApiPath } from "./queue-params";

/**
 * «Avanti!»: the next number the desk calls. Only cases sent and taken by nobody, oldest first
 * (the API's `sort=waiting`), so the waits past the threshold are always on the first page.
 * With an office chosen in the queue, only that office's: Loreto never calls whoever sits at
 * Centro.
 */
export function nextUpPath(office = ""): string {
  return queueApiPath({
    status: "submitted",
    practice: "",
    assignee: "none",
    priority: "",
    longestWaiting: true,
    erasure: false,
    q: "",
    office,
  });
}

export type NextUpReason = "overdue" | "near_ready" | "quick_review" | "oldest" | "only";
export type NextUp = { item: CaseListItem; reason: NextUpReason };

/**
 * The order is the reason, and the reason is what the strip says: first whoever has waited past
 * the two working days, then what Avanti found nearly ready, then a quick review, then the oldest.
 * Within each step the oldest goes first. `skip` leaves out cases already tried.
 */
export function pickNextUp(
  items: readonly CaseListItem[],
  skip: ReadonlySet<string> = new Set(),
): NextUp | null {
  const open = items.filter(
    (item) => item.status === "submitted" && !item.assignee && !skip.has(item.id),
  );
  const first = (test: (item: CaseListItem) => boolean) => open.find(test);
  const overdue = first((item) => item.waiting?.overdue === true);
  if (overdue) return { item: overdue, reason: "overdue" };
  const near = first((item) => item.aiPriority === "near_ready");
  if (near) return { item: near, reason: "near_ready" };
  const quick = first((item) => item.aiPriority === "quick_review");
  if (quick) return { item: quick, reason: "quick_review" };
  const oldest = open[0];
  if (!oldest) return null;
  return { item: oldest, reason: open.length === 1 ? "only" : "oldest" };
}

/** Why this one: one short sentence, true to the order above. */
export function nextUpReason({ item, reason }: NextUp): string {
  switch (reason) {
    case "overdue": {
      const days = item.waiting?.days ?? 0;
      return `aspetta da ${days === 1 ? "1 giorno" : `${days} giorni`}, oltre i 2 lavorativi`;
    }
    case "near_ready":
      return "quasi pronta secondo Avanti";
    case "quick_review":
      return "revisione rapida secondo Avanti";
    case "oldest":
      return "la più vecchia non assegnata";
    case "only":
      return "l’unica in attesa";
  }
}

/** Words every office name starts with (same rule as the citizen's entrance, office-start.tsx). */
const GENERIC_WORDS = new Set(["caf", "patronato", "centro", "di", "del", "della", "dei", "delle"]);

/**
 * The number on the ticket, as the desk would call it: the initial of the office (its first
 * telling word) and the last three digits of the reference. «Milano Loreto», AV-2026-000017 →
 * «M 017».
 */
export function ticketNumber(item: Pick<CaseListItem, "reference" | "office">): {
  letter: string;
  digits: string;
} {
  const digits = item.reference.replace(/\D/g, "").slice(-3).padStart(3, "0");
  const words = (item.office?.name ?? "")
    .trim()
    .split(/[\s'’.-]+/u)
    .filter(Boolean);
  const telling = words.find((word) => !GENERIC_WORDS.has(word.toLocaleLowerCase("it")));
  const letter = Array.from(telling ?? words[0] ?? "")[0]?.toLocaleUpperCase("it") ?? "";
  return { letter, digits };
}

/** How long a case has waited, said short: «oggi», «1 g», «9 g» (the row's clock says the rest). */
export function waitShort(days: number): string {
  return days === 0 ? "oggi" : `${days} g`;
}

/** The same wait as a phrase, for screen readers and tooltips. */
export function waitLong(days: number): string {
  return days === 0
    ? "arrivata oggi"
    : days === 1
      ? "arrivata ieri"
      : `in attesa da ${days} giorni`;
}
