"use client";

import { Check, Layers } from "lucide-react";
import { useRef, useState, type ReactNode, type RefObject } from "react";
import type { ChecklistItem, CitizenCase, DocumentSummary } from "@avanti/contracts";
import { paperPlan, placeDocument, type Placement } from "@avanti/core/papers";
import { ownerSuffix } from "@avanti/core/request-labels";
import { Button } from "@/components/ui/button";
import type { CitizenMessages, Widen } from "@/lib/citizen/messages-core";
import type { CitizenCaseApi } from "@/lib/citizen/use-citizen-case";
import { readinessOf } from "@/lib/citizen/view";
import { cn } from "@/lib/cn";
import { Bidi } from "./bidi";
import { ItemLabel } from "./item-label";
import { Sheet } from "./sheet";

type M = Widen<CitizenMessages>;
type Props = {
  doc: DocumentSummary;
  data: CitizenCase;
  api: CitizenCaseApi;
  m: M;
  /** The citizen has said where the document goes. */
  onPlaced: (items: ChecklistItem[]) => void;
};

/** Up to this many likely answers fit under the file; more are a list to open. */
const INLINE_CHOICES = 4;

const placementOf = (doc: DocumentSummary, data: CitizenCase) =>
  placeDocument(doc, data.checklist, data.documents, data.household);

const itemsOf = (ids: readonly string[], data: CitizenCase) =>
  ids.flatMap((id) => data.checklist.find((item) => item.id === id) ?? []);

function usePlace({ doc, data, api, onPlaced }: Omit<Props, "m">) {
  return async (ids: string[]) => {
    const items = itemsOf(ids, data);
    if (await api.placeDocument(doc, ids)) onPlaced(items);
  };
}

/**
 * Where a file added with the others goes. Avanti only suggests: until the citizen answers, the
 * file counts for nothing and nothing here looks done (no tick, no green).
 */
export function PlacementPrompt(props: Props) {
  const [choosing, setChoosing] = useState(false);
  const place = usePlace(props);
  const placement = placementOf(props.doc, props.data);
  const answers = useRef<HTMLDivElement>(null);
  return (
    <div ref={answers} tabIndex={-1} className="outline-none">
      <PlacementAnswers
        {...props}
        placement={placement}
        onPlace={place}
        onChoose={() => setChoosing(true)}
      />
      {/* One place for the sheet, whatever the question above becomes: when the reading ends while
          the list is open, what the citizen has already ticked must stay ticked. */}
      <PlacementSheet
        {...props}
        placement={placement}
        open={choosing}
        onOpenChange={setChoosing}
        onPlace={place}
        returnTo={answers}
      />
    </div>
  );
}

function PlacementAnswers({
  doc,
  data,
  api,
  m,
  placement,
  onPlace: place,
  onChoose,
}: Props & {
  placement: Placement;
  onPlace: (ids: string[]) => Promise<void>;
  onChoose: () => void;
}) {
  const busy = api.pending === `reassign:${doc.id}`;
  const proposed = itemsOf(placement.itemId ? [placement.itemId] : [], data)[0];
  const likely = itemsOf(placement.likely, data);
  if (doc.status === "processing")
    // The reading takes a few seconds; who knows the answer does not have to wait for it.
    return (
      <Button
        size="touch"
        variant="ghost"
        className="-ms-2 mt-1 px-2 text-stamp"
        onClick={onChoose}
      >
        {m.docs.chooseFromList}
      </Button>
    );
  if (proposed && placement.reason)
    return (
      <div className="mt-3">
        <p className="text-sm text-ink-2">
          {
            { read: m.docs.seemsRead, name: m.docs.seemsName, last: m.docs.seemsLast }[
              placement.reason
            ]
          }
        </p>
        <p className="mt-0.5 text-[1.0625rem] leading-snug font-semibold">
          <ItemLabel item={proposed} />
        </p>
        <div className="mt-2.5 flex flex-wrap gap-2">
          <Button
            size="touch"
            variant="tinted"
            loading={busy}
            className="min-h-12 flex-auto rounded-(--radius-touch)"
            onClick={() => void place([proposed.id])}
          >
            {m.docs.yesThis}
          </Button>
          <Button
            size="touch"
            variant="secondary"
            disabled={busy}
            className="min-h-12 flex-auto rounded-(--radius-touch)"
            onClick={onChoose}
          >
            {m.docs.notThis}
          </Button>
        </div>
      </div>
    );
  const inline = likely.length <= INLINE_CHOICES ? likely : [];
  // The paper is known and several people have it: the question is only whose it is.
  const whose =
    inline.length > 1 && inline.every((i) => i.memberId && i.title === inline[0]!.title);
  return (
    <div className="mt-3">
      <p className="font-semibold">{whose ? m.docs.whoseIsIt : m.docs.whatIsIt}</p>
      {whose && (
        <p className="text-sm text-ink-2">
          <Bidi text={inline[0]!.title} />
        </p>
      )}
      <div className="mt-2 grid grid-cols-[minmax(0,1fr)] gap-2">
        {inline.map((item) => (
          <button
            key={item.id}
            type="button"
            disabled={busy}
            onClick={() => void place([item.id])}
            className={cn(KEY, "min-h-14 w-full px-4")}
          >
            <span className="min-w-0">
              {whose ? <bdi>{item.memberName}</bdi> : <ItemLabel item={item} />}
            </span>
          </button>
        ))}
        <Button
          size="touch"
          variant={inline.length ? "ghost" : "tinted"}
          disabled={busy}
          className="min-h-12 rounded-(--radius-touch)"
          onClick={onChoose}
        >
          {m.docs.chooseFromList}
        </Button>
      </div>
    </div>
  );
}

/** «Sposta» on a document already on an item: the same list, for a file that landed wrong. */
export function MoveDocument(props: Props) {
  const { doc, data, m } = props;
  const [open, setOpen] = useState(false);
  const place = usePlace(props);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`${m.docs.move}: ${doc.fileName}`}
        // 44 px to the finger, one word to the eye.
        className="relative font-semibold text-stamp after:absolute after:-inset-x-3 after:-inset-y-3"
      >
        {m.docs.move}
      </button>
      {open && (
        <PlacementSheet
          {...props}
          placement={placementOf(doc, data)}
          open={open}
          onOpenChange={setOpen}
          onPlace={place}
        />
      )}
    </>
  );
}

function PlacementSheet({
  doc,
  data,
  m,
  placement,
  open,
  onOpenChange,
  onPlace,
  returnTo,
}: Props & {
  placement: Placement;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPlace: (ids: string[]) => Promise<void>;
  returnTo?: RefObject<HTMLElement | null>;
}) {
  const [several, setSeveral] = useState(false);
  const current = doc.checklistItemId;
  const [picked, setPicked] = useState<string[]>(current ? [current] : []);
  const items = itemsOf([...placement.likely, ...placement.others], data).filter(
    (item) => several || item.id !== current,
  );
  const todo = items.filter((item) => readinessOf(item, data) === "todo");
  const done = items.filter((item) => readinessOf(item, data) !== "todo");
  const close = (next: boolean) => {
    onOpenChange(next);
    if (!next) {
      setSeveral(false);
      setPicked(current ? [current] : []);
    }
  };
  const answer = (ids: string[]) => {
    close(false);
    void onPlace(ids);
  };
  const answerKey = (item: ChecklistItem, label: ReactNode, named = false) => (
    <button
      key={item.id}
      type="button"
      aria-label={named ? placeLabel(item) : undefined}
      aria-pressed={several ? picked.includes(item.id) : undefined}
      onClick={() =>
        several
          ? setPicked((ids) =>
              ids.includes(item.id) ? ids.filter((id) => id !== item.id) : [...ids, item.id],
            )
          : answer([item.id])
      }
      className={cn(
        KEY,
        named ? "min-h-12 flex-auto justify-center px-3.5" : "min-h-14 w-full px-4",
      )}
    >
      {several && (
        <span
          aria-hidden
          className="grid size-5 shrink-0 place-items-center rounded-sm border-[1.5px] border-line-field bg-surface in-aria-pressed:border-stamp in-aria-pressed:bg-stamp in-aria-pressed:text-on-stamp"
        >
          {picked.includes(item.id) && <Check className="size-3.5" strokeWidth={3} />}
        </span>
      )}
      <span className="min-w-0">{label}</span>
    </button>
  );
  // The same order as the page, each paper named once and one key per person: a list of fourteen
  // look-alike rows is read twice before the right one is found.
  const group = (title: string, list: ChecklistItem[]) =>
    list.length > 0 && (
      <section className="mt-6 first:mt-0">
        <h3 className="mb-2.5 text-sm font-semibold text-ink-2">{title}</h3>
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-2.5">
          {paperPlan(list)
            .flatMap(({ kinds }) => kinds)
            .map(({ requirementId, items: same }) => (
              <li key={`${requirementId}:${same[0]!.id}`}>
                {same.length === 1 ? (
                  answerKey(same[0]!, <ItemLabel item={same[0]!} />)
                ) : (
                  <div className="rounded-(--radius-touch) p-3.5 ring-1 ring-line ring-inset">
                    <p className="font-semibold">
                      <Bidi text={paperTitle(same[0]!.title)} />
                    </p>
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      {same.map((item) => answerKey(item, <bdi>{whoLabel(item)}</bdi>, true))}
                    </div>
                  </div>
                )}
              </li>
            ))}
        </ul>
      </section>
    );
  return (
    <Sheet
      open={open}
      onOpenChange={close}
      title={m.docs.whatIsIt}
      description={doc.fileName}
      closeLabel={m.common.close}
      returnTo={returnTo}
    >
      {several && <p className="mb-4 text-ink-2">{m.docs.severalHint}</p>}
      {group(m.docs.stillMissing, todo)}
      {group(m.docs.alreadyAdded, done)}
      {several ? (
        <div className="sticky bottom-0 -mx-6 mt-5 bg-surface px-6 pt-3">
          <Button
            size="lg"
            className="min-h-14 w-full rounded-(--radius-touch)"
            disabled={picked.length === 0}
            // The item the file is already on stays first: it is not moved, only copied.
            onClick={() => answer(picked)}
          >
            {m.docs.confirmPlaces}
          </Button>
        </div>
      ) : (
        <Button
          size="touch"
          variant="ghost"
          className="mt-4 w-full text-stamp"
          onClick={() => setSeveral(true)}
        >
          <Layers className="size-4" aria-hidden />
          {m.docs.several}
        </Button>
      )}
    </Sheet>
  );
}

/** One answer: a key to press, never a line of text. */
const KEY =
  "flex items-center gap-3 rounded-(--radius-touch) bg-surface py-2.5 text-start font-semibold ring-1 ring-line-strong transition-[transform,background-color] duration-150 ease-(--ease-out) ring-inset hover:bg-sunk active:scale-[0.98] disabled:opacity-45 aria-pressed:bg-stamp-wash aria-pressed:ring-stamp";

/** «Tessera sanitaria · Luca», for the line that says where a document went. */
export const placeLabel = (item: ChecklistItem) =>
  [item.title, ownerSuffix(item)].filter(Boolean).join(" · ");

/** Title without the part that tells one account from another («… · UniCredit»). */
export const paperTitle = (title: string) => title.split(" · ")[0]!;

/** What tells two items of the same paper apart: the bank, the person, or both. */
export const whoLabel = (item: ChecklistItem) =>
  [...item.title.split(" · ").slice(1), ownerSuffix(item)].filter(Boolean).join(" · ") ||
  paperTitle(item.title);
