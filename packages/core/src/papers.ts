import type { ChecklistItem, DocumentSummary, Member } from "@avanti/contracts";
import { ownerMatches } from "./owner";
import { itemReadiness } from "./readiness";
import type { RequirementId } from "./requirements";

/*
 * The citizen's papers: in what order to look for them, and where an uploaded file goes. Rules
 * only, light enough for the citizen's page (types, no texts, no zod).
 */

/**
 * - `home`: papers people already have in a drawer or a wallet;
 * - `request`: papers someone else issues (bank, employer, land registry, accountant);
 * - `later`: optional ones, which never hold the practice back.
 */
export type PaperGroup = "home" | "request" | "later";
export const PAPER_GROUPS: readonly PaperGroup[] = ["home", "request", "later"];

const source: Record<RequirementId, "home" | "request"> = {
  identity: "home",
  tax_code: "home",
  rent: "home",
  vehicle: "home",
  disability: "home",
  parent: "home",
  maintenance: "home",
  iban: "home",
  isee_certificate: "home",
  child_conditions: "home",
  tax_previous: "home",
  tax_expenses: "home",
  passport: "home",
  permit_current: "home",
  permit_work: "home",
  permit_study: "home",
  permit_family: "home",
  income: "request",
  exempt_income: "request",
  foreign_income: "request",
  account_certificate: "request",
  account_balance: "request",
  account_average: "request",
  investment: "request",
  excluded_savings: "request",
  property: "request",
  mortgage: "request",
  business: "request",
  foreign_assets: "request",
};

/** The papers most people can photograph at once come first; the rest keeps the checklist order. */
const FIRST = ["identity", "passport", "tax_code"];

export function paperGroup(item: Pick<ChecklistItem, "requirementId" | "required">): PaperGroup {
  if (!item.required) return "later";
  return source[item.requirementId as RequirementId] ?? "home";
}

export type PaperKind = { requirementId: string; items: ChecklistItem[] };

/**
 * One paper asked to several people («tessera sanitaria» for four) is one thing to look for:
 * same description, same «Dove lo trovo», one line per person.
 */
export function paperPlan(
  checklist: readonly ChecklistItem[],
): { group: PaperGroup; kinds: PaperKind[] }[] {
  return PAPER_GROUPS.flatMap((group) => {
    const kinds: PaperKind[] = [];
    for (const item of checklist) {
      if (paperGroup(item) !== group) continue;
      const kind = kinds.find((entry) => entry.requirementId === item.requirementId);
      if (kind) kind.items.push(item);
      else kinds.push({ requirementId: item.requirementId, items: [item] });
    }
    const rank = (kind: PaperKind) => {
      const index = FIRST.indexOf(kind.requirementId);
      return index === -1 ? FIRST.length : index;
    };
    return kinds.length ? [{ group, kinds: kinds.sort((a, b) => rank(a) - rank(b)) }] : [];
  });
}

/** `read`: the AI read the page. `name`: only the file name says so. `last`: nothing else is left. */
export type PlacementReason = "read" | "name" | "last";
export type Placement = {
  /** The item proposed, never applied on its own: the citizen says yes or picks another. */
  itemId: string | null;
  reason: PlacementReason | null;
  /** Items to offer first when there is no single answer («di chi è?»), then the ones left. */
  likely: string[];
  others: string[];
};

/** Below this an AI reading is a hint for the order of the choices, not something to propose. */
export const PLACEMENT_CONFIDENCE = 0.6;

const bankPapers = ["account_certificate", "account_balance", "account_average"];
const matches = (item: ChecklistItem, detected: string) =>
  item.requirementId === detected ||
  // One certificate has both values: read as either, it is still that sheet.
  (bankPapers.includes(detected) &&
    (item.requirementId === "account_certificate" ||
      (detected === "account_certificate" && bankPapers.includes(item.requirementId))));

type PlacedDocument = Pick<
  DocumentSummary,
  "id" | "status" | "analysis" | "checklistItemId" | "memberId"
>;

/**
 * Where an uploaded file goes, as far as it can honestly be told. Proposes one item only when
 * the evidence points to one: a paper two people have without a readable name is a question, and a
 * name that belongs to nobody in the family proposes nothing.
 */
export function placeDocument(
  document: PlacedDocument,
  checklist: readonly ChecklistItem[],
  documents: readonly PlacedDocument[],
  household: readonly Member[],
): Placement {
  // What the desk already decided takes no more papers.
  const open = checklist.filter((item) => item.status !== "verified" && item.status !== "waived");
  const todo = (item: ChecklistItem) => itemReadiness(item, documents) === "todo";
  const ask = (likely: ChecklistItem[]): Placement => ({
    itemId: null,
    reason: null,
    likely: likely.map((item) => item.id),
    others: [...open.filter(todo), ...open.filter((item) => !todo(item))]
      .filter((item) => !likely.includes(item))
      .map((item) => item.id),
  });
  const analysis = document.analysis;
  const detected = analysis?.detectedRequirementId ?? null;
  if (analysis && detected) {
    const same = open.filter((item) => matches(item, detected));
    const waiting = same.filter(todo);
    // Nothing of that kind is missing: a second page, or the back of the card.
    let candidates = waiting.length ? waiting : same;
    const read = analysis.engine === "ai";
    const owner = read ? analysis.ownerName : null;
    if (owner && candidates.some((item) => item.memberId)) {
      const owned = same.filter((item) => {
        const member = household.find((entry) => entry.id === item.memberId);
        return member && ownerMatches(owner, member);
      });
      if (!owned.length) return ask(candidates);
      const stillMissing = owned.filter(todo);
      candidates = stillMissing.length ? stillMissing : owned;
    }
    if (candidates.length === 1 && (!read || analysis.confidence >= PLACEMENT_CONFIDENCE)) {
      const item = candidates[0]!;
      // Two people have this paper and the page did not say whose it is: the only one still
      // missing is a guess, so it is asked.
      const certain = !item.memberId || owner !== null || same.length === 1;
      if (certain) return { ...ask([item]), itemId: item.id, reason: read ? "read" : "name" };
    }
    return ask(candidates);
  }
  const required = open.filter((item) => item.required && todo(item));
  const waitingFiles = documents.filter((entry) => !entry.checklistItemId);
  if (required.length === 1 && waitingFiles.length === 1 && document.status !== "processing")
    return { ...ask([required[0]!]), itemId: required[0]!.id, reason: "last" };
  return ask([]);
}
