import type { ChecklistItem } from "@avanti/contracts";
import { ownerSuffix } from "@avanti/core/request-labels";
import { Bidi } from "./bidi";

/**
 * A checklist item in a list to take along: the title, then whose it is on a line of its own in
 * 13 px ink-3, only when the title does not name them already (design audit C10: «(Prova)» at
 * the end of every title read as part of the document's name). Both isolated, for Italian terms
 * inside Arabic titles.
 */
export function ItemLabel({ item }: { item: Pick<ChecklistItem, "title" | "memberName"> }) {
  const owner = ownerSuffix(item);
  return (
    <span className="min-w-0 break-words">
      <Bidi text={item.title} />
      {owner && (
        <span dir="auto" className="block text-[0.8125rem] text-ink-3">
          {owner}
        </span>
      )}
    </span>
  );
}
