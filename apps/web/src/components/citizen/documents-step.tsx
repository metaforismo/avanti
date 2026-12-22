"use client";

import {
  AlertTriangle,
  ArrowDown,
  Bookmark,
  Camera,
  Check,
  ChevronDown,
  FileText,
  FileUp,
  History,
  MessageCircle,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useEffectEvent, useId, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import type { ChecklistItem, CitizenCase, DocumentSummary, Finding } from "@avanti/contracts";
import { Button } from "@/components/ui/button";
import { FileName } from "@/components/ui/file-name";
import { Notice } from "@/components/ui/notice";
import { Pill } from "@/components/ui/pill";
import { ProgressBar } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { useChanged } from "@/components/ui/use-changed";
import {
  documentsProgress,
  errorMessage,
  format,
  plural,
  type CitizenMessages,
  type Widen,
} from "@/lib/citizen/messages-core";
import type {
  CitizenCaseApi,
  DuplicateUpload,
  PendingUpload,
} from "@/lib/citizen/use-citizen-case";
import { forgetLost, lostFiles } from "@/lib/citizen/unsent-files";
import { cn } from "@/lib/cn";
import { directionOf } from "@/lib/citizen/document-language";
import { documentCountsOf, readinessOf, splitRequest } from "@/lib/citizen/view";
import { paperGroup, paperPlan, type PaperGroup, type PaperKind } from "@avanti/core/papers";
import type { Readiness } from "@avanti/core/readiness";
import { ownerSuffix, requestLabel } from "@avanti/core/request-labels";
import { ActionErrorNotice } from "./action-error";
import { Bidi } from "./bidi";
import type { StepProps } from "./citizen-app";
import { PhotoTips } from "./photo-tips";
import { MoveDocument, paperTitle, placeLabel, PlacementPrompt, whoLabel } from "./placement";
import { SaveLinkActions } from "./save-link";
import { onlineRetries } from "@/lib/citizen/online-retry";
import { rise } from "./motion";
import { Sheet } from "./sheet";
import { STEP_TITLE_ID } from "@/lib/citizen/view";

type M = Widen<CitizenMessages>;

const ACCEPT = "application/pdf,image/jpeg,image/png,image/webp,image/heic,.heic,.heif";

export function DocumentsStep({ api, data, m, goTo, token }: StepProps) {
  const counts = documentCountsOf(data);
  const progressLabel = documentsProgress(data.language, counts, m);
  const groups = useFrozenOrder(data);
  const allReady = counts.required > 0 && counts.ready === counts.required;
  const left = (group: PaperGroup) =>
    data.checklist.filter(
      (item) => paperGroup(item) === group && readinessOf(item, data) === "todo",
    ).length;
  // What is left, by where it is: the first thing people need to know is what they can do now.
  const leftWords = [
    left("home") > 0 && format(m.docs.leftHome, { n: left("home") }),
    left("request") > 0 && format(m.docs.leftRequest, { n: left("request") }),
  ].filter((part): part is string => Boolean(part));
  // A paper the desk added and has not matched yet is the desk's to sort, not the citizen's.
  const unplaced = data.documents.filter((doc) => !doc.checklistItemId && !doc.desk);
  const [placed, setPlaced] = useState<string | null>(null);
  const placedRef = useRef<HTMLParagraphElement>(null);
  const onPlaced = (items: ChecklistItem[]) => {
    setPlaced(items.map(placeLabel).join(", "));
    // The row just answered is gone: focus goes to the line that says where it went, right
    // before the next one, instead of falling back to the top of the page.
    requestAnimationFrame(() => placedRef.current?.focus({ preventScroll: true }));
  };
  const operatorMessage = data.status === "needs_citizen" ? lastOperatorMessage(data) : null;
  const request = operatorMessage ? splitRequest(operatorMessage.text, data.checklist) : null;
  // The bottom bar is portalled to <body>, which exists only in the browser: rendered once
  // hydrated, as the page arrives already drawn by the server.
  const mounted = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );

  // A waiting-room connection comes and goes: when the browser says it is back, what failed while
  // it was away is sent again without a tap the citizen may not know they need. A stall on a Wi-Fi
  // that never dropped still needs «Riprova».
  // Listening from the start, not from the failure on: the connection can come back before an
  // effect run after the failing render would have attached the listener.
  const retryLost = useEffectEvent(() => {
    for (const upload of api.uploads) if (upload.error === "network") api.retryUpload(upload.id);
  });
  useEffect(() => {
    const retries = onlineRetries(
      () => retryLost(),
      () => navigator.onLine,
    );
    window.addEventListener("online", retries.onOnline);
    return () => {
      window.removeEventListener("online", retries.onOnline);
      retries.cancel();
    };
  }, []);

  return (
    // minmax(0, 1fr) on every grid down to the files: a long unbroken file name must truncate,
    // not widen the column past a 320px screen.
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <div {...rise(0)}>
        <h1
          id={STEP_TITLE_ID}
          tabIndex={-1}
          className="font-display text-[clamp(1.75rem,9vw,2.125rem)] leading-[1.04] font-bold tracking-[-0.028em] outline-none"
        >
          {m.docs.title}
        </h1>
        {/* The header's «Documenti» segment is the only bar (design audit C7): here the count in
            words, green with the tick once every required document is ready. */}
        <p
          className={cn(
            "tabular mt-2 flex items-start gap-1.5 text-[0.9375rem]",
            allReady ? "font-semibold text-ok" : "text-ink-2",
          )}
        >
          {allReady && <Check className="mt-1 size-4 shrink-0" strokeWidth={3} aria-hidden />}
          <span>
            {progressLabel}
            {leftWords.length > 0 && (
              <span className="block font-semibold text-ink">
                {new Intl.ListFormat(data.language, { type: "unit", style: "short" }).format(
                  leftWords,
                )}
              </span>
            )}
          </span>
        </p>
      </div>

      {operatorMessage && request && (
        <section {...rise(1, "rounded-lg bg-warn-wash p-5 ring-1 ring-warn/20")}>
          <h2 className="flex items-center gap-2 font-display text-xl font-semibold text-warn">
            <MessageCircle className="size-5" aria-hidden />
            {m.request.title}
          </h2>
          {request.body && (
            <p dir="auto" className="mt-2 text-lg whitespace-pre-line text-ink">
              {request.body}
            </p>
          )}
          {request.items.length > 0 && (
            <ul className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-2">
              {request.items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => showItem(item.id)}
                    className="flex min-h-12 w-full items-center gap-3 rounded-md bg-surface px-4 py-2.5 text-start font-semibold text-ink ring-1 ring-warn/30 transition-transform ring-inset active:scale-[0.98]"
                  >
                    <span dir="auto" className="min-w-0 flex-1">
                      {requestLabel(item)}
                    </span>
                    {readinessOf(item, data) !== "todo" ? (
                      <Check className="size-5 shrink-0 text-ok" aria-hidden />
                    ) : (
                      <ArrowDown className="size-5 shrink-0 text-warn" aria-hidden />
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {data.language !== "it" &&
            (operatorMessage.originalText === null ||
              operatorMessage.originalText === operatorMessage.text) && (
              <p className="mt-2 text-sm text-ink-2">{m.request.untranslated}</p>
            )}
          <p className="mt-2 text-ink-2">{m.request.lead}</p>
        </section>
      )}

      {data.reuseNotice && (
        <Notice tone="info" size="md" icon={History}>
          <span dir="auto">{data.reuseNotice}</span>
        </Notice>
      )}

      <ActionErrorNotice error={api.actionError} m={m} onDismiss={api.clearActionError} />

      <AddTogether api={api} m={m} data={data} primary={counts.todo > 0} />

      {/* Always mounted: a live region that appears with its text is not announced. */}
      <p
        ref={placedRef}
        tabIndex={-1}
        role="status"
        className="-mt-3 flex items-start gap-2 text-body-sm font-semibold text-ok outline-none empty:hidden"
      >
        {placed && (
          <>
            <Check className="mt-0.5 size-4 shrink-0" strokeWidth={3} aria-hidden />
            <span className="min-w-0">{format(m.docs.placed, { title: placed })}</span>
          </>
        )}
      </p>

      {unplaced.length > 0 && (
        <section
          aria-labelledby="papers-to-sort"
          // Dashed, like everything still open: a suggestion must never look like a done thing.
          className="grid grid-cols-[minmax(0,1fr)] gap-3 rounded-lg border-[1.5px] border-dashed border-stamp/50 bg-stamp-wash/40 p-3.5"
        >
          <div className="px-1">
            <h2 id="papers-to-sort" className="font-display text-xl font-semibold">
              {plural(data.language, unplaced.length, m.docs.sort)}
            </h2>
            <p className="mt-1 text-body-sm text-ink-2">{m.docs.sortHint}</p>
          </div>
          <ul className="grid grid-cols-[minmax(0,1fr)] gap-2.5">
            {unplaced.map((doc) => (
              <DocumentRow
                key={doc.id}
                doc={doc}
                data={data}
                api={api}
                m={m}
                token={token}
                onPlaced={onPlaced}
              />
            ))}
          </ul>
        </section>
      )}

      {counts.todo > 0 && <PhotoTips m={m} defaultOpen={data.documents.length === 0} />}

      {groups.map(({ group, kinds }, index) => (
        <PaperGroupSection
          key={group}
          group={group}
          kinds={kinds}
          index={index}
          data={data}
          api={api}
          m={m}
          token={token}
          onPlaced={onPlaced}
        />
      ))}

      {counts.todo > 0 && (
        <section aria-labelledby="resume-later" className="px-1">
          <h2 id="resume-later" className="flex items-center gap-2 font-semibold">
            <Bookmark className="size-5 shrink-0 text-stamp" aria-hidden />
            {m.docs.resumeTitle}
          </h2>
          <p className="mt-1 mb-3 text-body-sm text-ink-3">{m.docs.resumeBody}</p>
          <SaveLinkActions m={m} title={data.reference} />
        </section>
      )}

      {/* Portalled: the step's entrance animation moves its content, and a moving ancestor
          would carry a fixed bar along with it. */}
      {mounted &&
        createPortal(
          <div
            lang={data.language}
            dir={directionOf(data.language)}
            className="fixed inset-x-0 bottom-0 z-20 animate-dock-in bg-surface shadow-dock"
          >
            <div className="mx-auto flex max-w-xl flex-col gap-2.5 px-5 pt-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
              {/* On a short screen the button alone: the sentence repeats the count above. */}
              <p
                className={cn(
                  "flex items-center gap-2 text-sm [@media(max-height:640px)]:hidden",
                  counts.todo + counts.checking + unplaced.length === 0
                    ? "font-semibold text-ok"
                    : "text-ink-2",
                )}
              >
                {counts.todo + counts.checking + unplaced.length === 0 && (
                  <Check className="cz-pop size-4 shrink-0" strokeWidth={3} aria-hidden />
                )}
                {unplaced.length > 0
                  ? plural(data.language, unplaced.length, m.docs.sort)
                  : counts.todo > 0
                    ? plural(data.language, counts.todo, m.docs.missing)
                    : counts.checking > 0
                      ? plural(data.language, counts.checking, m.docs.allUploaded)
                      : m.docs.allDone}
              </p>
              {/* While documents are missing, uploading is the next step: the way on stays, quieter. */}
              <Button
                size="lg"
                variant={counts.todo > 0 ? "secondary" : "primary"}
                className={cn(
                  "min-h-14 w-full rounded-(--radius-touch) text-[1.0625rem]",
                  // The way on is the primary ticket only once nothing is left to upload.
                  counts.todo === 0 && "ticket-btn",
                )}
                onClick={() => goTo("review")}
                disabled={api.uploads.some((u) => !u.error)}
              >
                {m.docs.toReview}
              </Button>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

const itemId = (id: string) => `item-${id}`;

/**
 * Brings a card under the sticky header and gives it focus, so a screen reader reads it next.
 * The card is focusable only for this jump: a card that always is would show a ring on every tap.
 */
function showItem(id: string) {
  const card = document.getElementById(itemId(id));
  if (!card) return;
  // An optional paper sits in a folded group: nothing can be scrolled to inside it.
  const folded = card.closest("details");
  if (folded) folded.open = true;
  card.tabIndex = -1;
  card.dataset.jumped = "";
  card.addEventListener(
    "blur",
    () => {
      card.removeAttribute("tabindex");
      delete card.dataset.jumped;
    },
    { once: true },
  );
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  card.scrollIntoView({ block: "start", behavior: still ? "auto" : "smooth" });
  card.focus({ preventScroll: true });
}

function lastOperatorMessage(data: CitizenCase) {
  for (let i = data.messages.length - 1; i >= 0; i--) {
    if (data.messages[i]!.role === "operator") return data.messages[i]!;
  }
  return null;
}

/**
 * The papers by where they are (at home, to request, optional), each kind once. Kinds already
 * done when the step opens go last in their group; the order is taken then and kept for the
 * visit: a card that becomes ready shows its tick where the citizen's thumb left it.
 */
function useFrozenOrder(data: CitizenCase) {
  const [done] = useState(
    () =>
      new Set(
        data.checklist.filter((item) => readinessOf(item, data) !== "todo").map((item) => item.id),
      ),
  );
  const rank = (kind: PaperKind) => Number(kind.items.every((item) => done.has(item.id)));
  return paperPlan(data.checklist).map(({ group, kinds }) => ({
    group,
    kinds: [...kinds].sort((a, b) => rank(a) - rank(b)),
  }));
}

/**
 * «Aggiungili tutti insieme»: many papers in one go, in any order. They land in «da sistemare»
 * with a suggestion each; the per-paper buttons below stay for who prefers one at a time.
 */
function AddTogether({
  api,
  m,
  data,
  primary,
}: {
  api: CitizenCaseApi;
  m: M;
  data: CitizenCase;
  primary: boolean;
}) {
  const lost = useSyncExternalStore(
    noSubscribe,
    () => lostFiles(data.id),
    () => 0,
  );
  const [lostSeen, setLostSeen] = useState(false);
  // A phone's camera gives back one photo at a time: after the first, the button asks for the next.
  const [shot, setShot] = useState(false);
  const uploads = api.uploads.filter((u) => u.checklistItemId === null);
  const picker = useFilePicker(api, null, () => setShot(true));
  return (
    <section
      aria-labelledby="add-together"
      className="rounded-lg bg-surface p-4 ring-1 ring-line-strong sm:p-5"
    >
      <h2 id="add-together" className="font-display text-xl font-semibold tracking-[-0.01em]">
        {m.docs.addAll}
      </h2>
      <p className="mt-1 text-body-sm text-ink-2">{m.docs.addAllHint}</p>
      {lost > 0 && !lostSeen && (
        <Notice
          tone="warn"
          className="mt-3"
          onDismiss={() => {
            forgetLost(data.id);
            setLostSeen(true);
          }}
          dismissLabel={m.common.close}
        >
          {plural(data.language, lost, m.docs.lost)}
        </Notice>
      )}
      <div className="relative mt-3.5 flex flex-col gap-2">
        {picker.inputs}
        <Button
          size="lg"
          variant={primary ? "primary" : "tinted"}
          className={cn(
            "hidden min-h-14 w-full rounded-(--radius-touch) text-[1.0625rem] pointer-coarse:inline-flex",
            primary && "ticket-btn",
          )}
          onClick={picker.camera}
        >
          <Camera className="size-5" aria-hidden />
          {shot ? m.docs.nextPhoto : m.docs.takePhoto}
        </Button>
        <Button
          size="lg"
          variant="secondary"
          className="hidden min-h-12 w-full rounded-(--radius-touch) pointer-coarse:inline-flex"
          onClick={picker.files}
        >
          <FileUp className="size-4" aria-hidden />
          {m.docs.chooseMany}
        </Button>
        {/* With a mouse there is one way in, and it is the main one. */}
        <Button
          size="lg"
          variant={primary ? "primary" : "tinted"}
          className={cn(
            "min-h-14 w-full rounded-(--radius-touch) text-[1.0625rem] pointer-coarse:hidden",
            primary && "ticket-btn",
          )}
          onClick={picker.files}
        >
          <FileUp className="size-5" aria-hidden />
          {m.docs.chooseMany}
        </Button>
      </div>
      <PendingUploads
        uploads={uploads}
        duplicates={api.duplicates.filter((d) => d.checklistItemId === null)}
        api={api}
        m={m}
      />
    </section>
  );
}

function PaperGroupSection({
  group,
  kinds,
  index,
  data,
  api,
  m,
  token,
  onPlaced,
}: {
  group: PaperGroup;
  kinds: PaperKind[];
  index: number;
  onPlaced: (items: ChecklistItem[]) => void;
} & CardProps) {
  const items = kinds.flatMap((kind) => kind.items);
  const doneCount = items.filter((item) => readinessOf(item, data) !== "todo").length;
  const complete = doneCount === items.length;
  // Optional papers wait folded, unless one already has something to look at.
  const [open] = useState(() => items.some((item) => item.status !== "missing" || item.note));
  const id = `papers-${group}`;
  const title = { home: m.docs.groupHome, request: m.docs.groupRequest, later: m.docs.groupLater }[
    group
  ];
  const hint = { home: null, request: m.docs.groupRequestHint, later: m.docs.groupLaterHint }[
    group
  ];
  const count = (
    <span
      aria-hidden
      className={cn(
        "tabular inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-sm font-semibold transition-colors duration-200",
        complete ? "bg-ok-wash text-ok" : "bg-sunk text-ink-2",
      )}
    >
      {complete && <Check className="size-3.5" strokeWidth={3} />}
      {doneCount}/{items.length}
    </span>
  );
  const cards = (
    <ul className="grid grid-cols-[minmax(0,1fr)] gap-2.5">
      {kinds.flatMap((kind) => {
        const shared = { data, api, m, token, onPlaced };
        // Different words for different people (the applicant's identity card, a relative's) are
        // different things to read: one card each.
        const same = kind.items.every((item) => item.description === kind.items[0]!.description);
        return kind.items.length > 1 && same ? (
          <KindCard key={kind.requirementId} items={kind.items} {...shared} />
        ) : (
          kind.items.map((item) => <ChecklistCard key={item.id} item={item} {...shared} />)
        );
      })}
    </ul>
  );
  const heading = "font-display text-xl font-semibold tracking-[-0.01em]";
  if (group === "later")
    return (
      <details open={open} {...rise(3 + index, "group")}>
        <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 rounded-sm px-1 [&::-webkit-details-marker]:hidden">
          <h2 id={id} className={cn(heading, "min-w-0 flex-1")}>
            {title}
          </h2>
          {count}
          <ChevronDown
            className="size-5 shrink-0 text-ink-3 transition-transform duration-200 group-open:rotate-180"
            aria-hidden
          />
        </summary>
        <p className="mb-3 px-1 text-body-sm text-ink-2">{hint}</p>
        {cards}
      </details>
    );
  return (
    <section aria-labelledby={id} {...rise(3 + index, "grid grid-cols-[minmax(0,1fr)] gap-3")}>
      <div className="px-1">
        <div className="flex items-center justify-between gap-3">
          <h2 id={id} className={cn(heading, "min-w-0")}>
            {title}
          </h2>
          {count}
        </div>
        {hint && <p className="mt-0.5 text-body-sm text-ink-2">{hint}</p>}
      </div>
      {cards}
    </section>
  );
}

type CardProps = { data: CitizenCase; api: CitizenCaseApi; m: M; token: string };

/** What paper it is and, on demand, where to find it. */
function PaperText({ item, m }: { item: ChecklistItem; m: M }) {
  const [howOpen, setHowOpen] = useState(false);
  const howId = useId();
  return (
    <>
      {/* Always whole: it says which paper counts. «Dove lo trovo» follows on the same line. */}
      <p className="mt-2 text-body-sm text-ink-2">
        {item.description}
        {item.howToGet && (
          <>
            {" "}
            <button
              type="button"
              aria-expanded={howOpen}
              aria-controls={howId}
              onClick={() => setHowOpen((v) => !v)}
              // 24 px tall in the text, 44 px to the finger.
              className="relative inline-flex items-center gap-0.5 rounded-sm font-semibold whitespace-nowrap text-stamp after:absolute after:-inset-x-1 after:-inset-y-2.5"
            >
              {m.docs.howToGet}
              <ChevronDown
                className={cn("size-4 transition-transform duration-200", howOpen && "rotate-180")}
                aria-hidden
              />
            </button>
          </>
        )}
      </p>
      {item.howToGet && howOpen && (
        <p
          id={howId}
          className="mt-2 animate-fade-in rounded-sm bg-sunk px-3 py-2.5 whitespace-pre-line text-ink-2"
        >
          {item.howToGet}
        </p>
      )}
    </>
  );
}

/**
 * The same paper asked to several people, or for several accounts: explained once, then a line
 * each. Four health cards were four cards of the same words.
 */
function KindCard({
  items,
  m,
  ...shared
}: CardProps & { items: ChecklistItem[]; onPlaced: (items: ChecklistItem[]) => void }) {
  const first = items[0]!;
  const done = items.every((item) => readinessOf(item, shared.data) !== "todo");
  const phase = useSettling(done);
  return (
    <li
      className={cn(
        "rounded-lg bg-surface p-4 ring-1 transition-[box-shadow] duration-200",
        done ? "ring-line" : "ring-line-strong",
      )}
    >
      <h3 className="text-[1.0625rem] leading-snug font-semibold">
        <Bidi text={paperTitle(first.title)} />
      </h3>
      {!(done && phase === "settled") && (
        <div
          className={cn(
            "transition-opacity duration-200 ease-(--ease-out)",
            phase === "fading" && "opacity-0",
          )}
        >
          <PaperText item={first} m={m} />
        </div>
      )}
      <ul className="mt-2 divide-y divide-line">
        {items.map((item) => (
          <PaperLine key={item.id} item={item} m={m} {...shared} />
        ))}
      </ul>
    </li>
  );
}

function PaperLine({
  item,
  data,
  api,
  m,
  token,
  onPlaced,
}: CardProps & { item: ChecklistItem; onPlaced: (items: ChecklistItem[]) => void }) {
  const readiness = readinessOf(item, data);
  const { status, shown, warn, changed } = useStatus(item, readiness);
  const done = readiness !== "todo";
  const who = whoLabel(item);
  const open = item.status !== "verified" && item.status !== "waived";
  const picker = useFilePicker(api, item.id);
  return (
    <li
      id={itemId(item.id)}
      aria-label={placeLabel(item)}
      className="py-2.5 outline-none last:pb-0 data-jumped:rounded-sm data-jumped:ring-2 data-jumped:ring-stamp"
    >
      <div className="flex items-center gap-3">
        <StatusMark readiness={readiness} warn={warn} shown={shown} changed={changed} />
        <div className="min-w-0 flex-1">
          {/* Never clamped: with two accounts at one bank the owner is what tells them apart. */}
          <p className="leading-snug font-semibold break-words">
            <bdi>{who}</bdi>
          </p>
          <StatusText readiness={readiness} status={status} m={m} />
        </div>
        {open && (
          <div className="relative flex shrink-0 gap-1.5">
            {picker.inputs}
            {done ? (
              <Button
                size="icon-lg"
                variant="ghost"
                className="rounded-(--radius-touch) text-stamp"
                aria-label={`${m.docs.addPage}: ${placeLabel(item)}`}
                onClick={picker.files}
              >
                <Plus className="size-5" aria-hidden />
              </Button>
            ) : (
              <>
                <Button
                  size="icon-lg"
                  variant="tinted"
                  className="hidden rounded-(--radius-touch) pointer-coarse:inline-flex"
                  aria-label={`${m.docs.takePhoto}: ${placeLabel(item)}`}
                  onClick={picker.camera}
                >
                  <Camera className="size-5" aria-hidden />
                </Button>
                <Button
                  size="icon-lg"
                  variant="secondary"
                  className="hidden rounded-(--radius-touch) pointer-coarse:inline-flex"
                  aria-label={`${m.docs.chooseFile}: ${placeLabel(item)}`}
                  onClick={picker.files}
                >
                  <FileUp className="size-5" aria-hidden />
                </Button>
                <Button
                  size="touch"
                  variant="tinted"
                  className="rounded-(--radius-touch) px-3.5 whitespace-nowrap pointer-coarse:hidden"
                  aria-label={`${m.docs.upload}: ${placeLabel(item)}`}
                  onClick={picker.files}
                >
                  <FileUp className="size-4" aria-hidden />
                  {m.docs.upload}
                </Button>
              </>
            )}
          </div>
        )}
      </div>
      <ItemDetails item={item} data={data} api={api} m={m} token={token} onPlaced={onPlaced} />
    </li>
  );
}

/** Under an item: what the desk wrote, what is wrong, the files and the ones on their way. */
function ItemDetails({
  item,
  data,
  api,
  m,
  token,
  onPlaced,
}: CardProps & { item: ChecklistItem; onPlaced: (items: ChecklistItem[]) => void }) {
  const documents = data.documents.filter((doc) => doc.checklistItemId === item.id);
  const findings = data.findings.filter(
    (f) =>
      f.checklistItemId === item.id &&
      !f.documentId &&
      f.severity !== "ok" &&
      f.code !== "checklist.missing",
  );
  return (
    <>
      {item.note && (
        <p className="mt-3 rounded-sm bg-warn-wash px-3 py-2.5 text-ink">
          <span className="font-semibold">{m.docs.operatorNote}: </span>
          {item.note}
        </p>
      )}
      {findings.map((finding) => (
        <FindingLine key={finding.id} finding={finding} />
      ))}
      {documents.length > 0 && (
        <ul className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-2">
          {documents.map((doc) => (
            <DocumentRow
              key={doc.id}
              doc={doc}
              data={data}
              api={api}
              m={m}
              token={token}
              onPlaced={onPlaced}
            />
          ))}
        </ul>
      )}
      <PendingUploads
        uploads={api.uploads.filter((u) => u.checklistItemId === item.id)}
        duplicates={api.duplicates.filter((d) => d.checklistItemId === item.id)}
        api={api}
        m={m}
      />
    </>
  );
}

function StatusText({
  readiness,
  status,
  m,
}: {
  readiness: Readiness;
  status: ChecklistItem["status"];
  m: M;
}) {
  // An empty dashed mark next to an upload key says «da caricare» by itself: written on every
  // line it was the most repeated word on the page. Read aloud, it is still needed.
  if (status === "missing") return <p className="sr-only">{m.docs.status.missing}</p>;
  return (
    <p
      className={cn(
        "mt-0.5 text-sm font-medium",
        // «Da rifare» is a step to take, not the citizen's mistake: warn, never danger.
        readiness === "ready" ? "text-ok" : readiness === "checking" ? "text-ink-3" : "text-warn",
      )}
    >
      {readiness === "checking" ? m.docs.statusChecking : m.docs.status[status]}
    </p>
  );
}

/**
 * The badge follows readiness: an optional item whose only file could not be read has no blocking
 * finding, so it stays «uploaded», yet the citizen still has something to look at.
 */
function shownStatus(item: ChecklistItem, readiness: Readiness) {
  return readiness === "todo" && item.status === "uploaded" ? "issue" : item.status;
}

/**
 * Where the item stands: a round mark at the start of the card and a short coloured line under
 * the title. The mark pops when an upload or the operator changes it, not when the page opens.
 */
function useStatus(item: ChecklistItem, readiness: Readiness) {
  const status = shownStatus(item, readiness);
  const shown = readiness === "checking" ? "checking" : status;
  const warn = status === "issue" || status === "rejected";
  return { status, shown, warn, changed: useChanged(shown) };
}

function StatusMark({
  readiness,
  warn,
  shown,
  changed,
}: {
  readiness: Readiness;
  warn: boolean;
  shown: string;
  changed: boolean;
}) {
  return (
    <span
      key={shown}
      aria-hidden
      className={cn(
        "grid size-8 shrink-0 place-items-center rounded-full [--cz-ring-color:var(--ok)]",
        readiness === "ready"
          ? "bg-ok text-white"
          : warn
            ? "bg-warn-wash text-warn"
            : readiness === "checking"
              ? "bg-stamp-wash text-stamp"
              : "border-[1.5px] border-dashed border-line-strong text-ink-3",
        changed && (readiness === "ready" ? "cz-pop cz-ring" : "cz-pop"),
      )}
    >
      {readiness === "checking" ? (
        <Spinner className="size-4" />
      ) : readiness === "ready" ? (
        <Check className="size-5" strokeWidth={3} />
      ) : warn ? (
        <AlertTriangle className="size-[1.125rem]" />
      ) : (
        <FileUp className="size-[1.125rem]" />
      )}
    </span>
  );
}

function ChecklistCard({
  item,
  data,
  api,
  m,
  token,
  onPlaced,
}: CardProps & { item: ChecklistItem; onPlaced: (items: ChecklistItem[]) => void }) {
  const documents = data.documents.filter((doc) => doc.checklistItemId === item.id);
  const readiness = readinessOf(item, data);
  const { status, shown, warn, changed } = useStatus(item, readiness);
  // Ready or being read: nothing for the citizen to do, so the card stops explaining, after a
  // moment: the explanation stays long enough for the tick to be seen where the photo was taken.
  const done = readiness !== "todo";
  const phase = useSettling(done);
  const compact = done && phase === "settled";

  return (
    <li
      id={itemId(item.id)}
      aria-labelledby={`${itemId(item.id)}-title`}
      className={cn(
        "rounded-lg bg-surface p-4 ring-1 transition-[box-shadow,background-color] duration-200 outline-none data-jumped:ring-2 data-jumped:ring-stamp",
        // Flat on the paper: what still waits for the citizen has the heavier edge.
        warn ? "bg-warn-wash/40 ring-warn/40" : done ? "ring-line" : "ring-line-strong",
        compact && "py-3.5",
      )}
    >
      <div className="flex items-center gap-3">
        <StatusMark readiness={readiness} warn={warn} shown={shown} changed={changed} />
        <div className="min-w-0 flex-1">
          <h3
            id={`${itemId(item.id)}-title`}
            className="text-[1.0625rem] leading-snug font-semibold"
          >
            <Bidi text={item.title} />
          </h3>
          {ownerSuffix(item) && (
            <p className="text-body-sm break-words text-ink-2">
              <bdi>{ownerSuffix(item)}</bdi>
            </p>
          )}
          <StatusText readiness={readiness} status={status} m={m} />
        </div>
      </div>
      {!compact && (
        <div
          className={cn(
            "transition-opacity duration-200 ease-(--ease-out)",
            phase === "fading" && "opacity-0",
          )}
        >
          <PaperText item={item} m={m} />
        </div>
      )}

      <ItemDetails item={item} data={data} api={api} m={m} token={token} onPlaced={onPlaced} />

      {item.status !== "verified" &&
        item.status !== "waived" &&
        (done ? (
          <AddPageLink api={api} m={m} checklistItemId={item.id} />
        ) : (
          <UploadButtons
            api={api}
            m={m}
            checklistItemId={item.id}
            hasDocuments={documents.length > 0}
          />
        ))}
    </li>
  );
}

function FindingLine({ finding }: { finding: Finding }) {
  const tone =
    finding.severity === "blocker"
      ? "text-danger"
      : finding.severity === "warning"
        ? "text-warn"
        : "text-ink-2";
  return (
    <p className={cn("mt-2 flex items-start gap-2 text-body-sm", tone)}>
      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
      {finding.message}
    </p>
  );
}

/**
 * The two ways to add a file: the camera (one photo, on phones) and the picker (as many files as
 * you like). `inputs` goes inside a `relative` box: they are absolute.
 */
function useFilePicker(api: CitizenCaseApi, checklistItemId: string | null, onPhoto?: () => void) {
  const cameraRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const onFiles = (input: HTMLInputElement) => {
    const files = Array.from(input.files ?? []);
    input.value = "";
    if (files.length) api.uploadAll(files, checklistItemId);
    return files.length > 0;
  };
  const shared = { type: "file", className: "sr-only", tabIndex: -1, "aria-hidden": true } as const;
  return {
    camera: () => cameraRef.current?.click(),
    files: () => fileRef.current?.click(),
    inputs: (
      <>
        <input
          ref={cameraRef}
          accept="image/*"
          capture="environment"
          onChange={(e) => {
            if (onFiles(e.target)) onPhoto?.();
          }}
          {...shared}
        />
        <input
          ref={fileRef}
          accept={ACCEPT}
          multiple
          onChange={(e) => onFiles(e.target)}
          {...shared}
        />
      </>
    ),
  };
}

function UploadButtons({
  api,
  m,
  checklistItemId,
  hasDocuments,
}: {
  api: CitizenCaseApi;
  m: M;
  checklistItemId: string;
  hasDocuments: boolean;
}) {
  const picker = useFilePicker(api, checklistItemId);
  return (
    // The same pair on every item still to do, on one row while it fits: they share it and wrap
    // whole when a language needs more room (a label never breaks inside a 48 px key).
    <div className="relative mt-3 flex flex-wrap gap-2">
      {picker.inputs}
      {/* Pointer type is decided in CSS, not after hydration: no layout shift on phones. */}
      <Button
        size="touch"
        type="button"
        variant="tinted"
        className="hidden min-h-12 flex-auto rounded-(--radius-touch) px-3.5 whitespace-nowrap pointer-coarse:inline-flex"
        onClick={picker.camera}
      >
        <Camera className="size-[1.125rem]" aria-hidden />
        {hasDocuments ? m.docs.addPage : m.docs.takePhoto}
      </Button>
      <Button
        size="touch"
        type="button"
        variant="tinted"
        // On phones the camera is the main way in; choosing a file steps back to a plain button.
        className="w-fit rounded-(--radius-touch) px-3.5 whitespace-nowrap pointer-coarse:min-h-12 pointer-coarse:w-auto pointer-coarse:flex-auto pointer-coarse:bg-surface pointer-coarse:text-ink pointer-coarse:ring-1 pointer-coarse:ring-line-strong pointer-coarse:ring-inset"
        onClick={picker.files}
      >
        <FileUp className="size-4" aria-hidden />
        <span className="pointer-coarse:hidden">
          {hasDocuments ? m.docs.addPage : m.docs.upload}
        </span>
        <span className="hidden pointer-coarse:inline">{m.docs.chooseFile}</span>
      </Button>
    </div>
  );
}

/**
 * Holding → fading → settled, after an item becomes done in this session: 1.2 s with the tick
 * and the explanation together, 200 ms of fade, then the compact card. Already done on opening:
 * settled from the start.
 */
function useSettling(done: boolean) {
  const [state, setState] = useState<{ done: boolean; phase: "holding" | "fading" | "settled" }>({
    done,
    phase: "settled",
  });
  if (state.done !== done) setState({ done, phase: done ? "holding" : "settled" });
  useEffect(() => {
    if (state.phase === "settled") return;
    const timer = window.setTimeout(
      () =>
        setState((current) => ({
          ...current,
          phase: current.phase === "holding" ? "fading" : "settled",
        })),
      state.phase === "holding" ? 1200 : 200,
    );
    return () => window.clearTimeout(timer);
  }, [state.phase]);
  return state.phase;
}

/** On a done item another page is a quiet link, not a second pair of big keys. */
function AddPageLink({
  api,
  m,
  checklistItemId,
}: {
  api: CitizenCaseApi;
  m: M;
  checklistItemId: string;
}) {
  const picker = useFilePicker(api, checklistItemId);
  return (
    <div className="relative">
      {picker.inputs}
      <button
        type="button"
        onClick={picker.files}
        className="-ms-1 mt-2 inline-flex min-h-11 items-center gap-1.5 rounded-sm px-1 text-[0.9375rem] font-semibold text-stamp"
      >
        <Plus className="size-4" aria-hidden />
        {m.docs.addPage}
      </button>
    </div>
  );
}

/** Problems of the file itself, whatever paper it turns out to be. */
const UNUSABLE = new Set(["document.illegible", "document.missing_pages", "document.failed"]);

/** Errors worth another try with the same file; size and format errors are not. */
const RETRYABLE = new Set<PendingUpload["error"]>(["network", "rate_limited", "internal"]);

function PendingUploads({
  uploads,
  duplicates,
  api,
  m,
}: {
  uploads: PendingUpload[];
  duplicates: DuplicateUpload[];
  api: CitizenCaseApi;
  m: M;
}) {
  const retryable = uploads.filter((u) => u.error && RETRYABLE.has(u.error));
  // The live region is always mounted: one that appears with its first item is not announced.
  return (
    <ul className="grid grid-cols-[minmax(0,1fr)] gap-2 not-empty:mt-3" aria-live="polite">
      {uploads.map((upload) => {
        const message = upload.error
          ? // The server's own words, in the case language: a PDF with too many pages.
            upload.message
            ? upload.message
            : upload.error === "compress"
              ? m.docs.compressFailed
              : // Upload conflicts are mostly the case limits, not a change made elsewhere.
                upload.error === "conflict"
                ? m.errors.generic
                : errorMessage(m, upload.error)
          : upload.progress >= 1
            ? m.docs.checking
            : m.docs.uploading;
        return (
          <li
            key={upload.id}
            className={cn(
              "flex animate-pop items-center gap-3 rounded-md p-2.5 ring-1 ring-inset",
              upload.error ? "bg-danger-wash ring-danger/20" : "bg-sunk ring-line",
            )}
          >
            <UploadTile upload={upload} />
            <div className="min-w-0 flex-1">
              <FileName name={upload.fileName} className="text-sm font-semibold" />
              <p className={cn("text-sm", upload.error ? "text-danger" : "text-ink-3")}>
                {message}
              </p>
              {!upload.error && upload.progress < 1 && (
                <ProgressBar
                  value={upload.progress * 100}
                  label={m.docs.uploading}
                  className="mt-1.5 h-1"
                />
              )}
            </div>
            {upload.error && RETRYABLE.has(upload.error) && (
              <Button variant="secondary" size="touch" onClick={() => api.retryUpload(upload.id)}>
                {m.common.retry}
              </Button>
            )}
            {upload.error && (
              <button
                type="button"
                onClick={() => api.dismissUpload(upload.id)}
                className="grid size-11 shrink-0 place-items-center rounded-full text-danger transition-transform duration-150 ease-(--ease-out) hover:bg-danger/10 active:scale-[0.92]"
                aria-label={m.common.close}
              >
                <X className="size-4" aria-hidden />
              </button>
            )}
          </li>
        );
      })}
      {retryable.length > 1 && (
        <li>
          <Button
            size="touch"
            variant="tinted"
            className="w-full rounded-(--radius-touch)"
            onClick={() => retryable.forEach((upload) => api.retryUpload(upload.id))}
          >
            {m.docs.retryAll}
          </Button>
        </li>
      )}
      {duplicates.length > 0 && (
        <li className="flex animate-pop items-center gap-3 rounded-md bg-sunk p-2.5 ps-3.5 ring-1 ring-line ring-inset">
          <div className="min-w-0 flex-1 text-sm text-ink-2">
            <p>{m.docs.duplicate}</p>
            {duplicates.map((file) => (
              <FileName key={file.id} name={file.fileName} className="font-semibold" />
            ))}
          </div>
          <button
            type="button"
            onClick={api.clearDuplicates}
            className="grid size-11 shrink-0 place-items-center rounded-full text-ink-3 transition-transform duration-150 ease-(--ease-out) hover:bg-line active:scale-[0.92]"
            aria-label={m.common.close}
          >
            <X className="size-4" aria-hidden />
          </button>
        </li>
      )}
    </ul>
  );
}

/**
 * The photo on its way up: the picture under a veil that lifts as the bytes go, then a spinner
 * while Avanti reads it. Without a picture (a PDF) the same tile shows the progress alone.
 */
function UploadTile({ upload }: { upload: PendingUpload }) {
  const reading = !upload.error && upload.progress >= 1;
  return (
    <span
      aria-hidden
      className="relative grid size-14 shrink-0 place-items-center overflow-hidden rounded-lg bg-surface ring-1 ring-line"
    >
      {upload.previewUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- a local blob of the citizen's own photo
        <img src={upload.previewUrl} alt="" className="absolute inset-0 size-full object-cover" />
      ) : (
        <FileText className="size-6 text-ink-3" />
      )}
      {!upload.error && (
        <span
          className="cz-veil absolute inset-0 bg-contrast/45"
          style={{ opacity: reading ? 1 : 0.25 + 0.5 * (1 - upload.progress) }}
        />
      )}
      {upload.error ? (
        <span className="absolute inset-0 grid place-items-center bg-danger/70 text-white">
          <AlertTriangle className="size-5" />
        </span>
      ) : (
        <Spinner
          className={cn("relative size-5", upload.previewUrl ? "text-white" : "text-stamp")}
        />
      )}
    </span>
  );
}

/**
 * An uploaded document with everything the citizen can do to it: look, delete, say where it goes.
 * The one row for both places: on its item («Sposta»), and among the ones to sort, where the
 * question of what it is takes the place of the check.
 */
function DocumentRow({
  doc,
  data,
  api,
  m,
  token,
  onPlaced,
}: CardProps & { doc: DocumentSummary; onPlaced: (items: ChecklistItem[]) => void }) {
  const [confirming, setConfirming] = useState(false);
  const unplaced = !doc.checklistItemId;
  const item = data.checklist.find((entry) => entry.id === doc.checklistItemId);
  const decided = item?.status === "verified" || item?.status === "waived";
  const rowId = useId();
  const confirmId = `${rowId}-confirm`;
  const trashRef = useRef<HTMLButtonElement>(null);
  const [previewing, setPreviewing] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);

  const openConfirm = () => {
    setConfirming(true);
    requestAnimationFrame(() => cancelRef.current?.focus());
  };
  const closeConfirm = () => {
    setConfirming(false);
    requestAnimationFrame(() => trashRef.current?.focus());
  };
  const removing = api.pending === `remove:${doc.id}`;
  const isImage = doc.mimeType.startsWith("image/") && doc.mimeType !== "image/heic";
  const fileUrl = `/api/c/${encodeURIComponent(token)}/documents/${doc.id}/file`;
  const thumbClass =
    "grid size-14 shrink-0 place-items-center overflow-hidden rounded-lg bg-sunk ring-1 ring-line transition-transform duration-150 ease-(--ease-out) active:scale-[0.95]";

  return (
    <li className="rounded-md bg-paper p-2.5 ring-1 ring-line">
      <div className="flex items-center gap-3">
        {/* Files are served as downloads: photos open here, other files are saved. */}
        {isImage ? (
          <button
            type="button"
            onClick={() => setPreviewing(true)}
            className={thumbClass}
            aria-label={`${m.docs.preview}: ${doc.fileName}`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- private, token-scoped file: no optimizer */}
            <img src={fileUrl} alt="" loading="lazy" className="size-full object-cover" />
          </button>
        ) : (
          <a
            href={fileUrl}
            download={doc.fileName}
            className={thumbClass}
            aria-label={`${m.docs.preview}: ${doc.fileName}`}
          >
            <FileText className="size-5 text-ink-3" aria-hidden />
          </a>
        )}
        <div className="min-w-0 flex-1">
          {doc.analysis?.detectedLabel && !unplaced ? (
            <p className="truncate text-sm font-semibold" dir="auto" title={doc.fileName}>
              {doc.analysis.detectedLabel}
            </p>
          ) : (
            <FileName name={doc.fileName} className="text-sm font-semibold" />
          )}
          <p className="flex flex-wrap items-center gap-x-2 text-sm text-ink-3">
            {doc.status === "processing" ? (
              <span className="inline-flex items-center gap-1.5">
                <Spinner className="size-3.5 shrink-0" />
                {m.docs.checking}
              </span>
            ) : (
              <>
                <span>
                  {doc.desk ? `${m.docs.fromDesk} · ` : ""}
                  <span dir="ltr">{formatSize(doc.sizeBytes, data.language)}</span>
                  {doc.pages && doc.pages > 1
                    ? ` · ${plural(data.language, doc.pages, m.docs.pages)}`
                    : ""}
                </span>
                {doc.reuse && (
                  <Pill tone="stamp">
                    <History aria-hidden />
                    {m.docs.reused.label} · {m.docs.reused[doc.reuse.status]}
                  </Pill>
                )}
              </>
            )}
            {!unplaced && !decided && !doc.desk && (
              <MoveDocument doc={doc} data={data} api={api} m={m} onPlaced={onPlaced} />
            )}
          </p>
        </div>
        {/* What the desk added is the desk's to move or delete (the API refuses it too). */}
        {!confirming && !doc.desk && (
          <button
            ref={trashRef}
            type="button"
            onClick={openConfirm}
            className="grid size-11 shrink-0 place-items-center rounded-full text-ink-3 transition-[background-color,color,transform] duration-150 ease-(--ease-out) hover:bg-danger-wash hover:text-danger active:scale-[0.92] active:bg-danger-wash active:text-danger"
            aria-label={`${m.common.remove}: ${doc.fileName}`}
          >
            <Trash2 className="size-4" aria-hidden />
          </button>
        )}
      </div>
      {/* Below the file, not beside it: two buttons in a long language would squeeze the name
          to nothing on a narrow phone. */}
      {confirming && (
        <div className="mt-2 flex animate-fade-in flex-wrap items-center gap-x-3 gap-y-1">
          <p id={confirmId} role="status" className="min-w-0 flex-1 basis-40 text-sm text-ink-2">
            {m.docs.removeConfirm}
          </p>
          <div role="group" aria-describedby={confirmId} className="flex shrink-0 gap-1">
            <Button
              size="touch"
              variant="danger"
              loading={removing}
              onClick={() => void api.removeDocument(doc.id)}
            >
              {m.common.remove}
            </Button>
            <Button size="touch" ref={cancelRef} variant="ghost" onClick={closeConfirm}>
              {m.common.cancel}
            </Button>
          </div>
        </div>
      )}
      {!unplaced && <DocumentCheck doc={doc} api={api} m={m} />}
      {/* Nobody has said what it is yet: only what is wrong with the file itself is worth saying,
          and «Letto: sembra a posto» would look like an answer. */}
      {unplaced &&
        data.findings
          .filter((f) => f.documentId === doc.id && UNUSABLE.has(f.code))
          .map((finding) => <FindingLine key={finding.id} finding={finding} />)}
      {unplaced && <PlacementPrompt doc={doc} data={data} api={api} m={m} onPlaced={onPlaced} />}
      {isImage && (
        <Sheet
          open={previewing}
          onOpenChange={setPreviewing}
          title={doc.analysis?.detectedLabel ?? doc.fileName}
          closeLabel={m.common.close}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- private, token-scoped file: no optimizer */}
          <img
            src={fileUrl}
            alt={doc.analysis?.detectedLabel ?? doc.fileName}
            className="max-h-[70dvh] w-full rounded-md bg-sunk object-contain"
          />
        </Sheet>
      )}
    </li>
  );
}

/**
 * What the immediate check found, in the citizen's language. A flagged document can be kept:
 * the citizen may know better (a renewal receipt, an old card still in use), and the
 * operator verifies it anyway.
 */
function DocumentCheck({ doc, api, m }: { doc: DocumentSummary; api: CitizenCaseApi; m: M }) {
  const check = doc.citizenCheck;
  if (doc.status === "processing" || check.status === "pending") return null;
  if (check.status === "ok")
    // Only an AI reading can say the document looks right; otherwise it is simply received.
    return doc.analysis?.engine === "ai" ? (
      <p className="mt-2 flex items-center gap-1.5 text-sm text-ok">
        <Check className="size-4 shrink-0" strokeWidth={3} aria-hidden />
        {m.docs.checkOk}
      </p>
    ) : (
      <p className="mt-2 text-sm text-ink-3">{m.docs.received}</p>
    );
  const problem = check.status === "problem";
  return (
    <div
      className={cn(
        "mt-3 rounded-sm px-3 py-2.5",
        problem ? "bg-danger-wash text-danger" : "bg-warn-wash text-warn",
      )}
    >
      <ul className="grid gap-1">
        {check.messages.map((message) => (
          <li key={message} className="flex items-start gap-2 text-body-sm">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span dir="auto">{message}</span>
          </li>
        ))}
      </ul>
      {doc.citizenKeptAt ? (
        <p className="mt-2 flex items-start gap-1.5 text-sm text-ink-2">
          <Check className="mt-0.5 size-4 shrink-0" aria-hidden />
          {m.docs.kept}
        </p>
      ) : (
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          <Button
            variant="secondary"
            size="touch"
            loading={api.pending === `keep:${doc.id}`}
            onClick={() => void api.keepDocument(doc.id)}
          >
            {m.docs.keep}
          </Button>
          <p className="min-w-0 flex-1 basis-48 text-sm text-ink-2">{m.docs.keepHint}</p>
        </div>
      )}
    </div>
  );
}

function formatSize(bytes: number, language: string) {
  const megabytes = bytes >= 1024 * 1024;
  return new Intl.NumberFormat(language, {
    style: "unit",
    unit: megabytes ? "megabyte" : "kilobyte",
    maximumFractionDigits: megabytes ? 1 : 0,
  }).format(megabytes ? bytes / (1024 * 1024) : Math.max(1, bytes / 1024));
}

const noSubscribe = () => () => {};
