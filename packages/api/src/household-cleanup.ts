import { and, eq } from "drizzle-orm";
import { documents, checklistReviews, type Database } from "@avanti/db";
import { buildHousehold, buildChecklist } from "@avanti/core";
import type { CaseRow } from "./dossier";

/** Files whose item or person is no longer in the case: they stay, under «non abbinati». */
export function detachedDocuments<T extends Pick<StoredDocument, "memberId" | "checklistItemId">>(
  before: Pick<CaseRow, "answers">,
  after: Pick<CaseRow, "answers" | "practiceId">,
  storedDocs: T[],
): T[] {
  const household = buildHousehold(after.answers);
  const ids = new Set(household.map((member) => member.id));
  const removed = new Set(
    buildHousehold(before.answers)
      .filter((member) => !ids.has(member.id))
      .map((member) => member.id),
  );
  const items = new Set(checklistIds(after));
  return storedDocs.filter(
    (document) =>
      (document.memberId && removed.has(document.memberId)) ||
      (document.checklistItemId && !items.has(document.checklistItemId)),
  );
}
type StoredDocument = typeof documents.$inferSelect;
const checklistIds = (row: Pick<CaseRow, "answers" | "practiceId">) =>
  row.practiceId
    ? buildChecklist(row.practiceId, row.answers, buildHousehold(row.answers), "it").map(
        (item) => item.id,
      )
    : [];

export async function detachRemovedMembers(db: Database, before: CaseRow, after: CaseRow) {
  const items = new Set(checklistIds(after));
  const storedDocs = await db.select().from(documents).where(eq(documents.caseId, after.id));
  for (const document of detachedDocuments(before, after, storedDocs))
    await db
      .update(documents)
      .set({ memberId: null, checklistItemId: null })
      .where(and(eq(documents.caseId, after.id), eq(documents.id, document.id)));
  const reviews = await db
    .select()
    .from(checklistReviews)
    .where(eq(checklistReviews.caseId, after.id));
  for (const review of reviews) {
    if (!items.has(review.itemId))
      await db
        .delete(checklistReviews)
        .where(
          and(eq(checklistReviews.caseId, after.id), eq(checklistReviews.itemId, review.itemId)),
        );
  }
}
