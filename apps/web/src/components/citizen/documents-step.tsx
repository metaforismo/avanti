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
import { Select } from "@/components/ui/field";
import { FileName } from "@/components/ui/file-name";
import { Notice } from "@/components/ui/notice";
import { Pill } from "@/components/ui/pill";
import { ProgressBar } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { useChanged } from "@/components/ui/use-changed";
import {
  documentsProgress,
  errorMessage,
  plural,
  type CitizenMessages,
  type Widen,
} from "@/lib/citizen/messages-core";
import type { CitizenCaseApi, PendingUpload } from "@/lib/citizen/use-citizen-case";
import { cn } from "@/lib/cn";
import { directionOf } from "@/lib/citizen/document-language";
import { documentCountsOf, readinessOf, splitRequest } from "@/lib/citizen/view";
import type { Readiness } from "@avanti/core/readiness";
import { ownerSuffix, requestLabel } from "@avanti/core/request-labels";
import { ActionErrorNotice } from "./action-error";
import { Bidi } from "./bidi";
import type { StepProps } from "./citizen-app";
import { PhotoTips } from "./photo-tips";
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
  const sections = useFrozenOrder(groupByMember(data, m));
  const allReady = counts.required > 0 && counts.ready === counts.required;
  // The photo tips sit right under the first document still to do: open until the first file
  // arrives (unusable photos are the first cause of calls to the CAF), one line after. Under
  // the first card, not above the list, so that card starts in the first screen at 320×568.
  const firstTodo = sections
    .flatMap((section) => section.items)
    .find((item) => readinessOf(item, data) === "todo")?.id;
  const tips = <PhotoTips m={m} defaultOpen={data.documents.length === 0} />;
  const unmatched = data.documents.filter((doc) => !doc.checklistItemId);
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
            "tabular mt-2 flex items-center gap-1.5 text-[0.9375rem]",
            allReady ? "font-semibold text-ok" : "text-ink-2",
          )}
        >
          {allReady && <Check className="size-4 shrink-0" strokeWidth={3} aria-hidden />}
          {progressLabel}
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

      {sections.map((section, index) => {
        const doneCount = section.items.filter((item) => readinessOf(item, data) !== "todo").length;
        const complete = doneCount === section.items.length;
        const split = section.items.findIndex((item) => item.id === firstTodo) + 1;
        const card = (item: ChecklistItem) => (
          <ChecklistCard key={item.id} item={item} data={data} api={api} m={m} token={token} />
        );
        return (
          <section
            key={section.key}
            aria-labelledby={`section-${section.key}`}
            {...rise(3 + index, "grid grid-cols-[minmax(0,1fr)] gap-3")}
          >
            <div className="flex items-center justify-between gap-3 px-1">
              <h2
                id={`section-${section.key}`}
                className="flex min-w-0 items-center gap-2.5 font-display text-xl font-semibold tracking-[-0.01em]"
              >
                {section.key !== "household" && (
                  <span
                    aria-hidden
                    className="grid size-8 shrink-0 place-items-center rounded-full bg-folder text-sm font-bold text-stamp"
                  >
                    {Array.from(section.title.trim())[0]?.toUpperCase()}
                  </span>
                )}
                <span className="line-clamp-2 min-w-0 break-words">
                  <Bidi text={section.title} />
                </span>
              </h2>
              <span
                aria-hidden
                className={cn(
                  "tabular inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-sm font-semibold transition-colors duration-200",
                  complete ? "bg-ok-wash text-ok" : "bg-sunk text-ink-2",
                )}
              >
                {complete && <Check className="size-3.5" strokeWidth={3} />}
                {doneCount}/{section.items.length}
              </span>
            </div>
            {split > 0 ? (
              <>
                <ul className="grid grid-cols-[minmax(0,1fr)] gap-2.5">
                  {section.items.slice(0, split).map(card)}
                </ul>
                {tips}
                {split < section.items.length && (
                  <ul className="grid grid-cols-[minmax(0,1fr)] gap-2.5">
                    {section.items.slice(split).map(card)}
                  </ul>
                )}
              </>
            ) : (
              <ul className="grid grid-cols-[minmax(0,1fr)] gap-2.5">{section.items.map(card)}</ul>
            )}
          </section>
        );
      })}

      {unmatched.length > 0 && (
        <section className="grid grid-cols-[minmax(0,1fr)] gap-3 rounded-lg bg-sunk p-4">
          <div>
            <h2 className="font-display text-xl font-semibold">{m.docs.unmatched}</h2>
            <p className="mt-1 text-ink-2">{m.docs.unmatchedHint}</p>
          </div>
          <ul className="grid grid-cols-[minmax(0,1fr)] gap-2">
            {unmatched.map((doc) => (
              <DocumentRow
                key={doc.id}
                doc={doc}
                data={data}
                api={api}
                m={m}
                token={token}
                showAssign
              />
            ))}
          </ul>
        </section>
      )}

      {/* Every document done: the tips stay reachable, folded, before the last upload. */}
      {firstTodo === undefined && tips}

      <section className="rounded-lg border-[1.5px] border-dashed border-line-strong p-5">
        <h2 className="font-semibold">{m.docs.uploadAny}</h2>
        <p className="mt-1 text-body-sm text-ink-3">{m.docs.uploadAnyHint}</p>
        <PendingUploads
          uploads={api.uploads.filter((u) => u.checklistItemId === null)}
          duplicate={api.duplicateUpload?.checklistItemId === null}
          api={api}
          m={m}
        />
        <UploadButtons api={api} m={m} checklistItemId={null} className="mt-4" />
      </section>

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
                  counts.todo + counts.checking === 0 ? "font-semibold text-ok" : "text-ink-2",
                )}
              >
                {counts.todo + counts.checking === 0 && (
                  <Check className="cz-pop size-4 shrink-0" strokeWidth={3} aria-hidden />
                )}
                {counts.todo > 0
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
 * The order of the cards is taken once, when the step opens: a card that becomes ready stays
 * where the citizen's thumb left it and shows its tick there, instead of sliding to the bottom
 * while another one takes its place. Items that appear later (an answer edited, a request from
 * the office) join at the end of their section; the next visit sorts again.
 */
function useFrozenOrder(sections: ReturnType<typeof groupByMember>) {
  const [order] = useState(() => sections.flatMap((section) => section.items.map((i) => i.id)));
  const rank = (id: string) => {
    const index = order.indexOf(id);
    return index === -1 ? Number.MAX_SAFE_INTEGER : index;
  };
  return sections.map((section) => ({
    ...section,
    items: [...section.items].sort((a, b) => rank(a.id) - rank(b.id)),
  }));
}

function groupByMember(data: CitizenCase, m: M) {
  const sections = new Map<string, { key: string; title: string; items: ChecklistItem[] }>();
  for (const item of data.checklist) {
    const key = item.memberId ?? "household";
    const title = item.memberId ? (item.memberName ?? m.members.title) : m.docs.household;
    if (!sections.has(key)) sections.set(key, { key, title, items: [] });
    sections.get(key)!.items.push(item);
  }
  // Required and unfinished first: what still needs doing is what people look for.
  const rank = (item: ChecklistItem) =>
    (item.required ? 0 : 2) + (readinessOf(item, data) === "todo" ? 0 : 1);
  // What is for the whole family comes first: at the bottom, under every person, it was the
  // item found only by scrolling, and the counts above did not seem to add up.
  const ordered = [...sections.values()].sort(
    (a, b) => Number(b.key === "household") - Number(a.key === "household"),
  );
  return ordered.map((section) => ({
    ...section,
    items: [...section.items].sort((a, b) => rank(a) - rank(b)),
  }));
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
}: {
  item: ChecklistItem;
  data: CitizenCase;
  api: CitizenCaseApi;
  m: M;
  token: string;
}) {
  const [howOpen, setHowOpen] = useState(false);
  const howId = useId();
  const documents = data.documents.filter((doc) => doc.checklistItemId === item.id);
  const findings = data.findings.filter(
    (f) =>
      f.checklistItemId === item.id &&
      !f.documentId &&
      f.severity !== "ok" &&
      f.code !== "checklist.missing",
  );
  const uploads = api.uploads.filter((u) => u.checklistItemId === item.id);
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
          <p
            className={cn(
              "mt-0.5 text-sm font-medium",
              // «Da caricare» is a step to take, not the citizen's mistake: warn, never danger.
              readiness === "ready"
                ? "text-ok"
                : readiness === "checking"
                  ? "text-ink-3"
                  : "text-warn",
            )}
          >
            {readiness === "checking" ? m.docs.statusChecking : m.docs.status[status]}
            {!item.required && <span className="font-normal text-ink-3"> · {m.docs.optional}</span>}
          </p>
        </div>
      </div>
      {!compact && (
        <div
          className={cn(
            "transition-opacity duration-200 ease-(--ease-out)",
            phase === "fading" && "opacity-0",
          )}
        >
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
                    className={cn(
                      "size-4 transition-transform duration-200",
                      howOpen && "rotate-180",
                    )}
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
        </div>
      )}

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
        <ul className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-2">
          {documents.map((doc) => (
            <DocumentRow key={doc.id} doc={doc} data={data} api={api} m={m} token={token} />
          ))}
        </ul>
      )}
      <PendingUploads
        uploads={uploads}
        duplicate={api.duplicateUpload?.checklistItemId === item.id}
        api={api}
        m={m}
      />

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
            className="mt-3"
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

function UploadButtons({
  api,
  m,
  checklistItemId,
  hasDocuments = false,
  className,
}: {
  api: CitizenCaseApi;
  m: M;
  checklistItemId: string | null;
  hasDocuments?: boolean;
  className?: string;
}) {
  const cameraRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const onFiles = (files: FileList | null) => {
    for (const file of Array.from(files ?? [])) void api.upload(file, checklistItemId);
  };

  return (
    // The same pair on every item still to do, on one row while it fits: they share it and wrap
    // whole when a language needs more room (a label never breaks inside a 48 px key).
    <div className={cn("flex flex-wrap gap-2", className)}>
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          onFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={fileRef}
        type="file"
        accept={ACCEPT}
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          onFiles(e.target.files);
          e.target.value = "";
        }}
      />
      {/* Pointer type is decided in CSS, not after hydration: no layout shift on phones. */}
      <Button
        size="touch"
        type="button"
        variant="tinted"
        className="hidden min-h-12 flex-auto rounded-(--radius-touch) px-3.5 whitespace-nowrap pointer-coarse:inline-flex"
        onClick={() => cameraRef.current?.click()}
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
        onClick={() => fileRef.current?.click()}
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
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={fileRef}
        type="file"
        accept={ACCEPT}
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          for (const file of Array.from(e.target.files ?? []))
            void api.upload(file, checklistItemId);
          e.target.value = "";
        }}
      />
      <button
        type="button"
        onClick={() => fileRef.current?.click()}
        className="-ms-1 mt-2 inline-flex min-h-11 items-center gap-1.5 rounded-sm px-1 text-[0.9375rem] font-semibold text-stamp"
      >
        <Plus className="size-4" aria-hidden />
        {m.docs.addPage}
      </button>
    </>
  );
}

/** Errors worth another try with the same file; size and format errors are not. */
const RETRYABLE = new Set<PendingUpload["error"]>(["network", "rate_limited", "internal"]);

function PendingUploads({
  uploads,
  duplicate,
  api,
  m,
}: {
  uploads: PendingUpload[];
  /** The last file picked here was already on the case: nothing was added (QA-08). */
  duplicate: boolean;
  api: CitizenCaseApi;
  m: M;
}) {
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
      {duplicate && (
        <li className="flex animate-pop items-center gap-3 rounded-md bg-sunk p-2.5 ps-3.5 ring-1 ring-line ring-inset">
          <p className="min-w-0 flex-1 text-sm text-ink-2">{m.docs.duplicate}</p>
          <button
            type="button"
            onClick={api.clearDuplicateUpload}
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

function DocumentRow({
  doc,
  data,
  api,
  m,
  token,
  showAssign = false,
}: {
  doc: DocumentSummary;
  data: CitizenCase;
  api: CitizenCaseApi;
  m: M;
  token: string;
  showAssign?: boolean;
}) {
  const [confirming, setConfirming] = useState(false);
  const selectId = useId();
  const confirmId = `${selectId}-confirm`;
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
  const reassigning = api.pending === `reassign:${doc.id}`;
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
          {doc.analysis?.detectedLabel ? (
            <p className="truncate text-sm font-semibold" dir="auto" title={doc.fileName}>
              {doc.analysis.detectedLabel}
            </p>
          ) : (
            <FileName name={doc.fileName} className="text-sm font-semibold" />
          )}
          <p className="truncate text-sm text-ink-3">
            {doc.status === "processing" ? (
              <span className="inline-flex items-center gap-1.5">
                <Spinner className="size-3.5" />
                {m.docs.checking}
              </span>
            ) : (
              <>
                {doc.desk ? `${m.docs.fromDesk} · ` : ""}
                <span dir="ltr">{formatSize(doc.sizeBytes, data.language)}</span>
                {doc.pages && doc.pages > 1
                  ? ` · ${plural(data.language, doc.pages, m.docs.pages)}`
                  : ""}
                {doc.reuse && (
                  <Pill tone="stamp" className="ms-2">
                    <History aria-hidden />
                    {m.docs.reused.label} · {m.docs.reused[doc.reuse.status]}
                  </Pill>
                )}
              </>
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
      <DocumentCheck doc={doc} api={api} m={m} />
      {showAssign && !doc.desk && (
        <div className="mt-3 flex items-center gap-2">
          <label htmlFor={selectId} className="shrink-0 text-sm text-ink-2">
            {m.docs.assignTo}
          </label>
          <Select
            id={selectId}
            value={doc.checklistItemId ?? ""}
            disabled={reassigning}
            onChange={(e) => void api.reassign(doc.id, e.target.value || null)}
            compact
            wrapperClassName="min-w-0 flex-1"
            className="text-sm"
          >
            <option value="">{m.docs.notAssigned}</option>
            {data.checklist.map((item) => (
              <option key={item.id} value={item.id}>
                {ownerSuffix(item) ? `${item.title} (${ownerSuffix(item)})` : item.title}
              </option>
            ))}
          </Select>
          {reassigning && <Spinner className="size-4 text-stamp" />}
        </div>
      )}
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
