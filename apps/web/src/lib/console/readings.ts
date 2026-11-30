import type { CaseDossier, ChecklistItem, DocumentSummary } from "@avanti/contracts";

/**
 * The highlighter in the dossier: what Avanti read and nobody has confirmed yet. Today the one
 * reading the dossier carries for every case, AI or not, is the document's type (and with it the
 * owner, year and expiry the check found): `analysis.detectedLabel`. It is confirmed when an
 * operator verifies the item the file belongs to. A rejected file, or an item marked not needed,
 * is a person's decision against it: no longer Avanti's reading in play, counted neither way.
 *
 * Not counted, on purpose: `facts[].source` is always «citizen» (packages/core/src/summary.ts),
 * and a DSU row read from a document carries no value until confirmed (the contract forces null);
 * the DSU amounts the AI proposes arrive with their own request, only when the sheet is open.
 */
export type Reading = "pending" | "confirmed";

export function documentReading(
  doc: DocumentSummary,
  item: Pick<ChecklistItem, "status"> | undefined,
): Reading | null {
  if (!doc.analysis?.detectedLabel || doc.rejectedAt) return null;
  if (!item) return "pending";
  if (item.status === "verified") return "confirmed";
  if (item.status === "rejected" || item.status === "waived") return null;
  return "pending";
}

export function readingCounts(dossier: Pick<CaseDossier, "documents" | "checklist">) {
  let read = 0;
  let confirmed = 0;
  for (const doc of dossier.documents) {
    const item = dossier.checklist.find((i) => i.id === doc.checklistItemId);
    const reading = documentReading(doc, item);
    if (!reading) continue;
    read += 1;
    if (reading === "confirmed") confirmed += 1;
  }
  return { read, confirmed };
}
