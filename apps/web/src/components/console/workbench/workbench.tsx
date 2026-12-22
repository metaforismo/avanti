"use client";

import { ArrowLeft, Check, ExternalLink, FileQuestion, PictureInPicture2, X } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import type { Route } from "next";
import type { CaseDossier, DocumentSummary, DsuPrefill } from "@avanti/contracts";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Notice } from "@/components/ui/notice";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Spinner } from "@/components/ui/spinner";
import { MISSING } from "@/components/ui/missing";
import { layerOpen } from "@/lib/open-layer";
import {
  acceptVersion,
  forgetProgress,
  markCopied,
  unmarkCopied,
  useDsuProgress,
} from "@/lib/console/dsu-progress";
import {
  changedSince,
  changedValues,
  clipboardValue,
  needsAttention,
  nextToDo,
  tally,
  workSections,
  type Tally,
  type WorkField,
} from "@/lib/console/dsu-workbench";
import { fullName } from "@/lib/console/labels";
import { forgetCase } from "@/lib/console/recent-cases";
import { useMediaQuery } from "@/lib/console/use-media-query";
import { useResource } from "@/lib/console/use-resource";
import { cn } from "@/lib/cn";
import { DocumentPane, documentName, useDocumentFiles } from "./document-pane";
import { FieldDeck, type DeckActions } from "./field-deck";
import { FieldList } from "./field-list";
import { useFrontWindow } from "./use-front-window";
import { useWorkbenchWrites } from "./use-workbench-writes";

/**
 * «Compila»: the DSU typed into the CAF's own software, field after field. Made for alt-tabbing:
 * one key copies the field on the ticket and calls the next, and coming back the next is there.
 */
export function Workbench({ caseId }: { caseId: string }) {
  const dossier = useResource<CaseDossier>(`/api/cases/${encodeURIComponent(caseId)}`);
  const back = `/console/pratiche/${encodeURIComponent(caseId)}` as Route;
  const gone = dossier.error?.status === 404;
  useEffect(() => {
    if (!gone) return;
    forgetCase(caseId);
    forgetProgress(caseId);
  }, [gone, caseId]);

  if (dossier.status === "loading")
    return (
      <div className="grid flex-1 place-items-center text-ink-3">
        <Spinner label="Caricamento della DSU" className="size-6" />
      </div>
    );
  if (!dossier.data || gone)
    return (
      <Message
        title={gone ? "Pratica non trovata" : "Fascicolo non disponibile"}
        action={
          gone ? (
            <Button asChild>
              <Link href="/console">Torna alle pratiche</Link>
            </Button>
          ) : (
            <Button variant="secondary" onClick={dossier.reload}>
              Riprova
            </Button>
          )
        }
      >
        {gone
          ? "Potrebbe essere stata eliminata o appartenere a un altro CAF."
          : dossier.error?.message}
      </Message>
    );
  if (!dossier.data.dsuSheet)
    return (
      <Message
        title="Nessuna DSU da compilare"
        action={
          <Button asChild>
            <Link href={back}>Torna al fascicolo</Link>
          </Button>
        }
      >
        Il prospetto c’è per l’ISEE ordinario, quando la pratica è classificata.
      </Message>
    );
  return <Bench dossier={dossier.data} setData={dossier.setData} back={back} />;
}

function Message({
  title,
  action,
  children,
}: {
  title: string;
  action: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="grid flex-1 place-items-center p-4">
      <EmptyState icon={FileQuestion} title={title} action={action} className="w-full max-w-xl">
        {children}
      </EmptyState>
    </div>
  );
}

/** Below this the document has no pane of its own: it takes the place of the list. */
const SPLIT = "(min-width: 56rem)";
type View = "all" | "check" | "document";

function Bench({
  dossier,
  setData,
  back,
}: {
  dossier: CaseDossier;
  setData: (dossier: CaseDossier) => void;
  back: Route;
}) {
  const caseId = dossier.id;
  const { front, open: openFront, close: closeFront } = useFrontWindow();
  const wide = useMediaQuery(SPLIT);
  const strip = !wide || front !== null;

  // Values the AI read, by version: a decision or a new file changes what is left to confirm.
  const prefill = useResource<DsuPrefill>(
    `/api/cases/${encodeURIComponent(caseId)}/ai/dsu-prefill?v=${encodeURIComponent(dossier.updatedAt)}`,
  );
  // Held while the next version loads: a value waiting for confirmation must not turn, even for a
  // moment, into a field that can be marked as done.
  const [lastPrefill, setLastPrefill] = useState(prefill.data);
  if (prefill.data && prefill.data !== lastPrefill) setLastPrefill(prefill.data);
  const proposals = (prefill.data ?? (prefill.error ? null : lastPrefill))?.fields;
  const sections = useMemo(() => workSections(dossier, proposals), [dossier, proposals]);
  const fields = useMemo(() => sections.flatMap((section) => section.fields), [sections]);

  const progress = useDsuProgress(caseId);
  const done = useMemo(() => new Set(progress.done), [progress]);
  const total = tally(fields, done);
  const attention = fields.filter(needsAttention).length;
  // The answers changed after the last copy: the marks may stand on values no longer true.
  const stale = progress.done.length > 0 && changedSince(dossier.timeline, progress.seen);
  const seen = stale ? progress.seen : dossier.updatedAt;

  const params = useSearchParams();
  // null: nothing left to copy. A quadro in the address starts there, else where work stopped.
  const [currentId, setCurrentId] = useState<string | null>(() => {
    const quadro = params.get("quadro");
    const asked = sections.filter((section) => section.quadro === quadro);
    const inQuadro = asked.flatMap((section) => section.fields);
    return (
      (
        nextToDo(inQuadro, null, done).field ??
        inQuadro[0] ??
        nextToDo(fields, null, done).field ??
        null
      )?.id ?? null
    );
  });
  const field = fields.find((entry) => entry.id === currentId) ?? null;
  const section = sections.find((entry) => entry.id === field?.sectionId) ?? null;
  const [openDoc, setOpenDoc] = useState<{ id: string; page: number | null } | null>(
    field?.document ?? null,
  );
  const [view, setView] = useState<View>("all");
  // In the strip a field to read opens its document by itself; a choice made by hand holds for
  // that field only.
  const [chosenOn, setChosenOn] = useState<string | null>(null);
  const [docFilter, setDocFilter] = useState<string | null>(null);
  const [clipboard, setClipboard] = useState<{ label: string; skipped: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const deck = useRef<HTMLDivElement>(null);
  const files = useDocumentFiles(caseId, dossier.documents, openDoc?.id ?? null);
  const writes = useWorkbenchWrites(caseId, setData);

  const needsReading = field?.state === "read" || field?.state === "ai";
  const shownView: View = !strip
    ? view === "document"
      ? "all"
      : view
    : chosenOn === currentId || !needsReading || !field?.document
      ? view
      : "document";

  const filtered = docFilter
    ? sections.map((entry) => ({
        ...entry,
        fields: entry.fields.filter((item) => item.document?.id === docFilter),
      }))
    : shownView === "check"
      ? sections.map((entry) => ({ ...entry, fields: entry.fields.filter(needsAttention) }))
      : null;
  const listed = filtered?.filter((entry) => entry.fields.length > 0) ?? sections;

  // A value that changed while the page is open (a code corrected, a colleague's edit) is to be
  // copied again.
  const previous = useRef(fields);
  useEffect(() => {
    const changed = changedValues(previous.current, fields);
    previous.current = fields;
    if (changed.length) unmarkCopied(caseId, changed);
  }, [caseId, fields]);

  function go(next: WorkField | null) {
    setCurrentId(next?.id ?? null);
    setChosenOn(null);
    setProblem(null);
    writes.clearError();
    if (next?.document) setOpenDoc(next.document);
    if (view === "document") setView("all");
    // After the render: a field with an input takes the focus itself.
    window.setTimeout(() => {
      const box = deck.current;
      if (box && !box.contains(box.ownerDocument.activeElement)) box.focus({ preventScroll: true });
    });
  }

  /** On to the next field to work on; a filtered list first finishes its own. */
  function goNext(from: WorkField, all: WorkField[] = fields, marked: ReadonlySet<string> = done) {
    if (filtered) {
      const inView = all.filter((entry) =>
        docFilter ? entry.document?.id === docFilter : needsAttention(entry),
      );
      const here = nextToDo(inView, from.id, marked);
      if (here.field) {
        go(here.field);
        return 0;
      }
      setDocFilter(null);
      setView("all");
    }
    const next = nextToDo(all, from.id, marked);
    go(next.field);
    return next.skipped;
  }

  /** The window the operator is in: a clipboard write needs the focused one. */
  const clipboardOf = () =>
    (front?.document.hasFocus() ? front : window).navigator.clipboard as Clipboard | undefined;

  function copy(target: WorkField, text: string) {
    // Moves on at once, so that a quick second press copies the next one; goes back if the
    // browser refuses the clipboard.
    markCopied(caseId, target.id, seen);
    const skipped = goNext(target, fields, new Set([...done, target.id]));
    setClipboard({ label: target.label, skipped });
    const write = clipboardOf()?.writeText(text) ?? Promise.reject(new Error("no clipboard"));
    write.catch(() => {
      unmarkCopied(caseId, [target.id]);
      go(target);
      setClipboard(null);
      setProblem("Copia non riuscita: seleziona il valore e copialo a mano.");
    });
  }

  const deckActions: DeckActions = {
    advance() {
      if (!field) return;
      if (field.state === "ai") return setProblem("Prima controllalo sul documento e conferma.");
      if (field.state === "doubt" && field.value === null)
        return setProblem("Il documento va prima verificato nel fascicolo.");
      if (field.copy !== null) return copy(field, field.copy);
      if (field.state === "missing" || field.state === "caf" || field.state === "none") {
        // In the list of what is missing, Enter reads on instead of leaving it.
        if (shownView === "check") step(1, "field");
        else goNext(field);
        return;
      }
      markCopied(caseId, field.id, seen);
      goNext(field, fields, new Set([...done, field.id]));
    },
    confirm() {
      if (field?.proposal) void writes.decide(dossier, field.proposal.fieldId, "accept");
    },
    discard() {
      if (field?.proposal) void writes.decide(dossier, field.proposal.fieldId, "reject");
    },
    undo() {
      if (field) unmarkCopied(caseId, [field.id]);
      deck.current?.focus({ preventScroll: true });
    },
    async save(value) {
      if (!field?.edit || !section?.memberId) return false;
      setProblem(null);
      // Written now, inside the key press: some browsers refuse it after the server's answer.
      const copied =
        value !== null &&
        (await (
          clipboardOf()?.writeText(clipboardValue(field.label, value)) ?? Promise.reject()
        ).then(
          () => true,
          () => false,
        ));
      if (copied) setClipboard({ label: field.label, skipped: 0 });
      const saved = await writes.updateMember(dossier, section.memberId, { [field.edit]: value });
      if (!saved) return false;
      if (!stale) acceptVersion(caseId, saved.updatedAt);
      const after = workSections(saved, proposals).flatMap((entry) => entry.fields);
      // Before marking this one: a corrected code changes the birth data copied from it.
      unmarkCopied(caseId, changedValues(fields, after));
      previous.current = after;
      const now = after.find((entry) => entry.id === field.id);
      // The letters do not match the name, or the field was emptied: stay and show it.
      if (!now || now.copy === null || now.state === "doubt") {
        // The input is gone: a screen reader hears what became of the field.
        window.setTimeout(() => deck.current?.focus({ preventScroll: true }));
        return true;
      }
      if (!copied) {
        setProblem("Salvato, ma la copia non è riuscita: copialo da qui.");
        return true;
      }
      markCopied(caseId, field.id, stale ? progress.seen : saved.updatedAt);
      const skipped = goNext(now, after, new Set([...done, field.id]));
      setClipboard({ label: field.label, skipped });
      return true;
    },
    showDocument() {
      if (field?.document) setOpenDoc(field.document);
      setView("document");
      setChosenOn(currentId);
    },
  };

  function openDocument(doc: DocumentSummary) {
    setOpenDoc({ id: doc.id, page: null });
    if (docFilter === doc.id) return setDocFilter(null);
    setDocFilter(doc.id);
    setView("all");
    const own = fields.filter((entry) => entry.document?.id === doc.id);
    const first = nextToDo(own, null, done).field ?? own[0];
    if (first) {
      setCurrentId(first.id);
      setChosenOn(null);
      setProblem(null);
    }
  }

  /** ↑ ↓ through every field, ← → from one quadro to the next. */
  function step(delta: 1 | -1, by: "field" | "quadro") {
    const list = listed.flatMap((entry) => entry.fields);
    if (by === "field") {
      const at = list.findIndex((entry) => entry.id === currentId);
      const next = list[at < 0 ? (delta > 0 ? 0 : list.length - 1) : at + delta];
      if (next) go(next);
      return;
    }
    const at = listed.findIndex((entry) => entry.id === section?.id);
    const next = listed[at < 0 ? 0 : at + delta];
    if (next) go(next.fields.find((entry) => !done.has(entry.id)) ?? next.fields[0] ?? null);
  }

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || layerOpen()) return;
    const target = event.target as Element | null;
    const tag = target?.tagName ?? "";
    const typing = ["INPUT", "TEXTAREA", "SELECT"].includes(tag);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      return step(event.key === "ArrowDown" ? 1 : -1, "field");
    }
    // Held down it would run through the whole form, one clipboard over the other.
    if (event.repeat) return event.key === "Enter" ? event.preventDefault() : undefined;
    if (typing) return;
    // A button or a link in focus keeps its own Enter.
    if (event.key === "Enter" && target?.closest?.("a, button, summary")) return;
    const run: Record<string, (() => void) | undefined> = {
      enter: deckActions.advance,
      c: deckActions.advance,
      v: field?.state === "ai" ? deckActions.confirm : undefined,
      r: field?.state === "ai" ? deckActions.discard : undefined,
      d: strip
        ? () => {
            setView(shownView === "document" ? "all" : "document");
            setChosenOn(currentId);
          }
        : undefined,
      arrowright: () => step(1, "quadro"),
      arrowleft: () => step(-1, "quadro"),
    };
    const action = run[event.key.toLowerCase()];
    if (!action) return;
    event.preventDefault();
    action();
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onKey(event);
    window.addEventListener("keydown", listen);
    front?.addEventListener("keydown", listen);
    return () => {
      window.removeEventListener("keydown", listen);
      front?.removeEventListener("keydown", listen);
    };
  }, [front]);

  // A click in a PDF gives the keyboard to the browser's viewer, and Enter stops working when
  // the operator comes back from the software. Take it back when the window is left, or when the
  // pointer returns to the fields.
  const release = useCallback((page: Document) => {
    const active = page.activeElement;
    if (active?.tagName === "IFRAME") (active as HTMLElement).blur();
  }, []);
  useEffect(() => {
    const pages = front ? [document, front.document] : [document];
    const id = window.setInterval(() => {
      for (const page of pages) if (!page.hasFocus()) release(page);
    }, 400);
    return () => window.clearInterval(id);
  }, [front, release]);

  const name = fullName(dossier.citizen) ?? dossier.headline;
  const docShown = dossier.documents.find((doc) => doc.id === docFilter);
  const documents = (
    <DocumentPane
      dossier={dossier}
      files={files}
      openId={openDoc?.id ?? null}
      page={openDoc?.page ?? null}
      onOpen={openDocument}
    />
  );

  const column = (
    <div
      className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface"
      onPointerEnter={(event) => release(event.currentTarget.ownerDocument)}
    >
      <div className="shrink-0 px-3 pt-3 sm:px-4 sm:pt-4">
        {field && section ? (
          <FieldDeck
            key={field.id}
            field={field}
            section={section}
            dossier={dossier}
            done={done.has(field.id)}
            pending={writes.pending}
            actions={deckActions}
            deckRef={deck}
            canEdit={dossier.status !== "closed"}
            documentToggle={strip && shownView !== "document"}
          />
        ) : (
          <Finished
            total={total}
            attention={attention}
            back={back}
            onCheck={() => setView("check")}
            onRestart={() => {
              forgetProgress(caseId);
              setClipboard(null);
              go(nextToDo(fields, null, new Set()).field);
            }}
          />
        )}
        <div className="flex min-h-9 items-center py-1.5 text-[0.8125rem] leading-5">
          {problem || writes.error ? (
            <p role="alert" className="font-medium text-danger">
              {problem ?? writes.error}
            </p>
          ) : (
            <p role="status" className="min-w-0 truncate text-ink-3">
              {clipboard && (
                <>
                  Negli appunti: <span className="font-semibold text-ink-2">{clipboard.label}</span>
                  {clipboard.skipped > 0 && (
                    <span className={MISSING.operator.text}>
                      {" · "}
                      {clipboard.skipped === 1
                        ? "saltato 1 che manca"
                        : `saltati ${clipboard.skipped} che mancano`}
                    </span>
                  )}
                </>
              )}
            </p>
          )}
        </div>
        {stale && (
          <Notice
            tone="warn"
            className="mb-3"
            action={
              <Button
                size="sm"
                variant="secondary"
                onClick={() => acceptVersion(caseId, dossier.updatedAt)}
              >
                Ho ricontrollato
              </Button>
            }
          >
            Le risposte sono cambiate dopo la tua ultima copia: ricontrolla i valori già copiati.
          </Notice>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2 border-b border-line px-3 pb-2.5 sm:px-4">
        {docShown ? (
          <p className="flex h-8 min-w-0 flex-1 items-center gap-1.5 text-sm text-ink-2">
            <span className="min-w-0 truncate">
              Campi di <span className="font-semibold text-ink">{documentName(docShown)}</span>
            </span>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Mostra tutti i campi"
              onClick={() => setDocFilter(null)}
            >
              <X className="size-4" aria-hidden />
            </Button>
          </p>
        ) : (
          <SegmentedControl<View>
            label="Mostra"
            value={shownView}
            onChange={(next) => {
              setView(next);
              setChosenOn(currentId);
            }}
            className="max-sm:w-fit"
            options={[
              { value: "all", label: "Tutti" },
              {
                value: "check",
                label: (
                  <>
                    Da completare <span className="tabular text-danger">{attention}</span>
                  </>
                ),
              },
              ...(strip ? [{ value: "document" as const, label: "Documento" }] : []),
            ]}
          />
        )}
      </div>
      <div className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {shownView === "document" && strip ? (
          <div className="h-full min-h-80">{documents}</div>
        ) : listed.length === 0 ? (
          <p className="p-6 text-sm text-ink-2">
            {docFilter
              ? "Nessun campo della DSU viene da questo documento."
              : "Non manca niente e non c’è niente da controllare."}
          </p>
        ) : (
          <>
            <FieldList
              sections={listed}
              currentId={currentId}
              done={done}
              flat={filtered !== null}
              onSelect={go}
              onCopy={(target) => target.copy !== null && copy(target, target.copy)}
            />
            <SheetNotes sheet={dossier.dsuSheet!} />
          </>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line bg-surface ps-2 pe-3 sm:gap-3 sm:ps-3 sm:pe-4">
        <Button asChild variant="ghost" size="sm" className="px-2 text-ink-2 max-sm:size-11">
          <Link href={back} aria-label="Torna al fascicolo">
            <ArrowLeft className="rtl-flip size-4" aria-hidden />
            <span className="max-sm:hidden">Fascicolo</span>
          </Link>
        </Button>
        <span aria-hidden className="h-5 w-px bg-line max-sm:hidden" />
        <h1 className="min-w-0 truncate text-base font-semibold">
          <span className="sr-only">Compila la DSU di </span>
          <span dir="auto">{name}</span>
        </h1>
        <span
          className="shrink-0 font-mono text-[0.8125rem] text-ink-3 max-md:hidden"
          translate="no"
        >
          {dossier.reference}
        </span>
        <span className="shrink-0 text-[0.8125rem] text-ink-3 max-lg:hidden">
          Redditi {dossier.dsuSheet!.referenceYear}, patrimoni al 31/12/
          {dossier.dsuSheet!.referenceYear}
        </span>
        <TotalProgress total={total} />
        {wide && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => (front ? closeFront() : void openFront())}
          >
            <PictureInPicture2 className="size-4" aria-hidden />
            {front ? "Riporta qui" : "Tieni in primo piano"}
          </Button>
        )}
      </header>
      {wide ? (
        <div
          className={cn(
            "grid min-h-0 flex-1",
            front
              ? "grid-cols-1"
              : "grid-cols-[minmax(0,1fr)_27rem] xl:grid-cols-[minmax(0,1fr)_31rem]",
          )}
        >
          <section aria-label="Documento" className="min-h-0 min-w-0">
            {documents}
          </section>
          {!front && (
            <section aria-label="Campi della DSU" className="flex min-h-0 border-s border-line">
              {column}
            </section>
          )}
        </div>
      ) : (
        column
      )}
      {front &&
        createPortal(
          <div className="flex h-dvh flex-col overflow-hidden bg-surface text-ink">{column}</div>,
          front.document.body,
        )}
    </div>
  );
}

function TotalProgress({ total }: { total: Tally }) {
  const { done, toDo } = total;
  return (
    <p className="ms-auto flex shrink-0 items-center gap-2.5 text-sm text-ink-2">
      <span aria-hidden className="h-1 w-24 overflow-hidden rounded-full bg-line max-md:hidden">
        <span
          className="block size-full origin-left bg-ink transition-transform duration-200 ease-(--ease-out) motion-reduce:transition-none"
          style={{ transform: `scaleX(${toDo ? done / toDo : 0})` }}
        />
      </span>
      <span className="tabular">
        <span className="font-semibold text-ink">{done}</span> di {toDo}
        <span className="sr-only"> campi fatti</span>
      </span>
    </p>
  );
}

function Finished({
  total,
  attention,
  back,
  onCheck,
  onRestart,
}: {
  total: Tally;
  attention: number;
  back: Route;
  onCheck: () => void;
  onRestart: () => void;
}) {
  return (
    <div className="ticket-edge console-arrive rounded-md" data-tear>
      <div className="flex min-h-52 flex-col rounded-md">
        <div className="flex-1 px-5 pt-4 pb-3">
          <p role="status" className="flex items-center gap-2 text-lg leading-8 font-semibold">
            <Check className="size-5" aria-hidden />
            {total.toDo === 0 ? "Niente da copiare" : "Hai finito quello che c’era"}
          </p>
          <p className="text-sm text-ink-2">
            {attention === 0
              ? "Non manca niente."
              : attention === 1
                ? "Resta 1 campo da completare."
                : `Restano ${attention} campi da completare.`}
          </p>
        </div>
        <div className="ticket-tear flex shrink-0 items-center gap-2 px-5">
          <Button asChild className="h-11 min-w-0 flex-1">
            <Link href={back}>Torna al fascicolo</Link>
          </Button>
          {attention > 0 && (
            <Button variant="secondary" className="h-11" onClick={onCheck}>
              Vedi quali
            </Button>
          )}
          {total.done > 0 && (
            <Button variant="ghost" className="h-11 px-3" onClick={onRestart}>
              Ricomincia
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/** What the model is and what the sheet does not decide: read once, out of the way after. */
function SheetNotes({ sheet }: { sheet: NonNullable<CaseDossier["dsuSheet"]> }) {
  return (
    <details className="border-t border-line text-[0.8125rem] leading-5 text-ink-2">
      <summary className="flex min-h-11 cursor-pointer items-center px-4 font-medium text-ink-2 hover:text-ink">
        Modello DSU {sheet.modelYear} e limiti del prospetto
      </summary>
      <div className="grid gap-2 px-4 pb-5">
        {sheet.notes.map((note) => (
          <p key={note}>{note}</p>
        ))}
        <a
          href={sheet.modelUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-6 items-center gap-1 justify-self-start font-semibold text-stamp underline underline-offset-4"
        >
          Modello ufficiale
          <ExternalLink className="size-3.5" aria-hidden />
        </a>
      </div>
    </details>
  );
}
