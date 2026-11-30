import type { CitizenCase } from "@avanti/contracts";
import { documentCountsOf } from "./view";

/** Words every office name starts with: their initial would be «C» or «P» for nearly all. */
const GENERIC_WORDS = new Set(["caf", "patronato", "centro", "di", "del", "della", "dei", "delle"]);

/** «CAF Demo Milano» → «D», «Milano Centro» → «M»: the first word that tells it apart. */
export function tellingInitial(name: string) {
  const words = name
    .trim()
    .split(/[\s'’.-]+/u)
    .filter(Boolean);
  const telling = words.find((word) => !GENERIC_WORDS.has(word.toLocaleLowerCase("it")));
  return Array.from(telling ?? words[0] ?? "")[0]?.toLocaleUpperCase("it") ?? "";
}

/**
 * The number on the citizen's ticket, written as the console's «Avanti!» calls it: the office's
 * initial and the last three digits of the code («M 017»). Same rule as `ticketNumber` in
 * lib/console/next-up.ts (ticket.test.ts holds them together), so the desk and the phone show
 * the same number.
 */
export function ticketNumber(data: Pick<CitizenCase, "reference" | "office">) {
  const digits = data.reference.replace(/\D/g, "").slice(-3).padStart(3, "0");
  return { letter: tellingInitial(data.office?.name ?? ""), digits };
}

export type TicketStepKey = "need" | "interview" | "documents" | "review";
export type TicketStep = { key: TicketStepKey; state: "done" | "current" | "todo" };

const STEP_KEYS: TicketStepKey[] = ["need", "interview", "documents", "review"];

/**
 * The four steps of the practice as the server sees them: done, the one waiting now, still to
 * come. Sent means all done. Documents count as done only with every required one ready.
 */
export function ticketSteps(
  data: Pick<CitizenCase, "step" | "checklist" | "documents">,
): TicketStep[] {
  const step = data.step;
  const sent = step === "submitted";
  const at = step === "submitted" ? STEP_KEYS.length : STEP_KEYS.indexOf(step);
  const counts = documentCountsOf(data);
  return STEP_KEYS.map((key, index) => {
    if (sent) return { key, state: "done" };
    // The summary opens with documents still missing: those stay a step in progress.
    if (key === "documents" && at >= index)
      return { key, state: counts.todo + counts.checking > 0 ? "current" : "done" };
    return { key, state: index < at ? "done" : index === at ? "current" : "todo" };
  });
}

/** «2/7» on the ticket: only once the practice has a list of documents. */
export function ticketDocuments(data: Pick<CitizenCase, "step" | "checklist" | "documents">) {
  if (data.step !== "documents" && data.step !== "review") return null;
  const counts = documentCountsOf(data);
  return counts.required > 0 ? { ready: counts.ready, required: counts.required } : null;
}
