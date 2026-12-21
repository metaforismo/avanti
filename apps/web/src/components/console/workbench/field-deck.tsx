"use client";

import { AlertTriangle, ArrowRight, Check, FileText, X } from "lucide-react";
import Link from "next/link";
import {
  useId,
  useState,
  type ComponentProps,
  type FormEvent,
  type ReactNode,
  type Ref,
} from "react";
import type { Route } from "next";
import { parseTaxCode, taxCodeErrors } from "@avanti/core/codice-fiscale";
import type { CaseDossier } from "@avanti/contracts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { MISSING } from "@/components/ui/missing";
import { clipboardValue, type WorkField, type WorkSection } from "@/lib/console/dsu-workbench";
import { cn } from "@/lib/cn";
import { documentName } from "./document-pane";

export type DeckActions = {
  /** Copies (or marks as typed) the current field and moves on: the one key of the page. */
  advance: () => void;
  confirm: () => void;
  discard: () => void;
  undo: () => void;
  save: (value: string | null) => Promise<boolean>;
  showDocument: () => void;
};

/**
 * The field being worked on, always in the same place: what the eyes land on after an alt-tab.
 * It is the queue's ticket («Avanti!»): the quadro where the number would be, the value where
 * the name would be, and one button that calls the next.
 */
export function FieldDeck({
  field,
  section,
  dossier,
  done,
  pending,
  actions,
  deckRef,
  canEdit,
  documentToggle,
}: {
  field: WorkField;
  section: WorkSection;
  dossier: CaseDossier;
  done: boolean;
  pending: string | null;
  actions: DeckActions;
  deckRef: Ref<HTMLDivElement>;
  canEdit: boolean;
  /** Shown where the document has no pane of its own. */
  documentToggle: boolean;
}) {
  const doc = field.document
    ? dossier.documents.find((entry) => entry.id === field.document!.id)
    : undefined;
  const [editing, setEditing] = useState(false);
  const edit = canEdit ? field.edit : null;
  const typing = edit !== null && (editing || field.value === null);
  const person = section.memberName;
  const shown = field.proposal ? proposalText(field) : field.value;

  return (
    <div className="ticket-edge rounded-md" data-tear>
      <div
        ref={deckRef}
        // Focused as the walk moves on: a screen reader hears the new field, and Enter here is
        // the page's key, not a button's. No ring: it is not a control.
        tabIndex={-1}
        role="group"
        aria-label={[`Quadro ${section.quadro}`, field.label, person, shown, sourceText(field)]
          .filter(Boolean)
          .join(", ")}
        className="flex min-h-52 flex-col rounded-md outline-none"
      >
        {typing ? (
          <MemberField
            field={field}
            kind={edit}
            section={section}
            stored={
              edit === "taxCode"
                ? (dossier.household.find((m) => m.id === section.memberId)?.taxCode ?? "")
                : (field.value ?? "")
            }
            pending={pending !== null}
            onCancel={field.value !== null ? () => setEditing(false) : undefined}
            onSkip={actions.advance}
            onSave={async (value) => {
              const saved = await actions.save(value);
              if (saved) setEditing(false);
              return saved;
            }}
          />
        ) : (
          <>
            <Upper field={field} section={section}>
              <p
                data-deck-value
                translate="no"
                dir="auto"
                className={cn(
                  "mt-0.5 leading-8 font-semibold tabular-nums select-text",
                  (shown?.length ?? 0) > 26 ? "text-lg leading-6" : "text-2xl",
                  shown === null && "text-lg font-medium text-ink-2",
                  field.label === "Codice fiscale" && "font-mono text-xl tracking-[0.04em]",
                )}
              >
                {field.state === "ai" ? (
                  <span className="console-reading">{shown}</span>
                ) : (
                  (shown ?? emptyText(field))
                )}
              </p>
              <p className="mt-1 text-[0.8125rem] leading-5 text-ink-3">
                {field.state === "read" && doc ? (
                  <span dir="auto">{documentName(doc)}</span>
                ) : (
                  <span className={cn(field.state === "missing" && MISSING.operator.text)}>
                    {sourceText(field)}
                  </span>
                )}
                {field.document?.role === "source" && field.document.page
                  ? `, pagina ${field.document.page}`
                  : ""}
                {field.copy !== null && field.copy !== field.value && (
                  <>
                    {" · si copia "}
                    <span className="font-semibold text-ink-2">{field.copy}</span>
                  </>
                )}
              </p>
              {(field.note || field.proposal?.note) && (
                <p
                  className={cn(
                    "mt-2 flex items-start gap-1.5 text-[0.8125rem] leading-[1.125rem]",
                    field.state === "doubt" ? "text-warn" : "text-ink-3",
                  )}
                >
                  {field.state === "doubt" && (
                    <AlertTriangle className="mt-px size-4 shrink-0" aria-hidden />
                  )}
                  <span>{field.proposal?.note ?? field.note}</span>
                </p>
              )}
              {doc && documentToggle && (
                <button
                  type="button"
                  onClick={actions.showDocument}
                  className="mt-1 inline-flex min-h-8 max-w-full items-center gap-1.5 text-start text-[0.8125rem] font-semibold text-stamp underline underline-offset-4"
                >
                  <FileText className="size-3.5 shrink-0" aria-hidden />
                  <span className="truncate">
                    {field.document?.role === "check"
                      ? `Controlla su ${documentName(doc)}`
                      : "Apri il documento"}
                  </span>
                </button>
              )}
            </Upper>
            <TearOff>
              {field.state === "ai" ? (
                <>
                  <Main onClick={actions.confirm} keys="V" loading={pending === "prefill:accept"}>
                    <Check className="size-4" aria-hidden />
                    Conferma
                  </Main>
                  <Button
                    variant="secondary"
                    className="h-11"
                    loading={pending === "prefill:reject"}
                    onClick={actions.discard}
                    aria-keyshortcuts="R"
                  >
                    <X className="size-4" aria-hidden />
                    Scarta
                  </Button>
                </>
              ) : field.state === "doubt" && field.value === null ? (
                <Button asChild variant="secondary" className="h-11 flex-1">
                  <Link href={verifyHref(dossier.id, doc?.id)}>Verifica nel fascicolo</Link>
                </Button>
              ) : (
                <Main onClick={actions.advance} keys="↵">
                  {field.copy !== null
                    ? done
                      ? "Copia di nuovo"
                      : "Copia e avanti"
                    : field.state === "read" || field.value !== null
                      ? "Fatto, avanti"
                      : "Avanti"}
                  <ArrowRight className="rtl-flip size-4" aria-hidden />
                </Main>
              )}
              {edit && field.value !== null && (
                <Button variant="ghost" className="h-11 px-3" onClick={() => setEditing(true)}>
                  Modifica
                </Button>
              )}
              {done && (
                <Button variant="ghost" className="h-11 px-3" onClick={actions.undo}>
                  Da fare
                </Button>
              )}
            </TearOff>
          </>
        )}
      </div>
    </div>
  );
}

/** The quadro where the queue's ticket has its number, then what is asked and of whom. */
function Upper({
  field,
  section,
  children,
}: {
  field: WorkField;
  section: WorkSection;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-1 items-start gap-4 px-5 pt-4 pb-3">
      <span
        aria-hidden
        className="w-9 shrink-0 font-mono text-lg leading-5 font-semibold tracking-tight text-ink"
      >
        {section.quadro}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm leading-5 text-pretty text-ink-2">
          {field.label}
          {section.memberName && (
            <span dir="auto" className="text-ink-3">
              {" · "}
              {section.memberName}
            </span>
          )}
        </p>
        {children}
      </div>
    </div>
  );
}

const TearOff = ({ children }: { children: ReactNode }) => (
  <div className="ticket-tear flex shrink-0 items-center gap-2 px-5">{children}</div>
);

const verifyHref = (caseId: string, documentId?: string) =>
  `/console/pratiche/${encodeURIComponent(caseId)}${documentId ? `?documento=${encodeURIComponent(documentId)}` : ""}` as Route;

/** The filled button: the same place and height for every field. */
function Main({
  children,
  keys,
  ...props
}: Omit<ComponentProps<typeof Button>, "className"> & { keys: string }) {
  return (
    <Button
      {...props}
      data-deck-main
      aria-keyshortcuts={keys === "↵" ? "Enter" : keys}
      className="h-11 min-w-0 flex-1 px-5"
    >
      {children}
      <span
        aria-hidden
        className="ms-1 grid h-5 min-w-5 place-items-center rounded-xs bg-current/15 px-1.5 font-mono text-[0.6875rem] leading-none pointer-coarse:hidden"
      >
        {keys}
      </span>
    </Button>
  );
}

export function proposalText(field: WorkField): string | null {
  const value = field.proposal?.value;
  if (value === undefined) return null;
  return typeof value === "number"
    ? value.toFixed(2).replace(".", ",")
    : clipboardValue(field.label, value);
}

/** Where a value comes from, in the operator's words. Never drops the «not confirmed». */
export function sourceText(field: WorkField): string {
  if (field.state === "ai") return "Letto dall’AI, da confermare";
  if (field.state === "none") return "Escluso dal cittadino";
  switch (field.source) {
    case "answer":
      return "Risposta del cittadino";
    case "operator":
      return "Inserito dall’operatore";
    case "tax_code":
      return "Ricavato dal codice fiscale";
    case "caf":
      return "A cura del CAF";
    case "document":
      return field.value === null ? "Nel documento verificato" : "Letto nel documento, confermato";
    default:
      return field.state === "doubt" ? "Documento da verificare" : "Manca nel fascicolo";
  }
}

const emptyText = (field: WorkField) =>
  field.state === "read"
    ? "Leggilo nel documento"
    : field.state === "caf"
      ? "Lo decide il CAF"
      : field.state === "doubt"
        ? "Non ancora verificato"
        : "Manca";

/**
 * Fiscal code or surname, typed with the card beside it. The code is checked here, character by
 * character, before it leaves the browser; the server checks it again. Never logged.
 */
function MemberField({
  field,
  kind,
  section,
  stored,
  pending,
  onSave,
  onSkip,
  onCancel,
}: {
  field: WorkField;
  kind: "taxCode" | "lastName";
  section: WorkSection;
  stored: string;
  pending: boolean;
  onSave: (value: string | null) => Promise<boolean>;
  /** Typed straight into the CAF's software from the card: nothing to save here. */
  onSkip: () => void;
  onCancel?: () => void;
}) {
  const [text, setText] = useState(stored);
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  const taxCode = kind === "taxCode";
  const empty = !text.trim() && !stored;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    if (empty) return onSkip();
    const value = text.trim();
    if (value && taxCode) {
      const result = parseTaxCode(value, new Date().toISOString().slice(0, 10));
      if (!result.ok) return setError(taxCodeErrors[result.error]);
    }
    // An emptied field removes the value: the operator corrects a mistake, not only adds.
    await onSave(value || null);
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-1 flex-col">
      <Upper field={field} section={section}>
        <Input
          autoFocus
          value={text}
          onChange={(event) => {
            setText(taxCode ? event.target.value.toUpperCase() : event.target.value);
            setError(null);
          }}
          aria-label={`${field.label} di ${section.memberName ?? ""}`}
          aria-invalid={error ? true : undefined}
          aria-describedby={`${id}-hint`}
          placeholder={taxCode ? "16 caratteri" : "Come sul documento"}
          maxLength={taxCode ? 24 : 80}
          autoComplete="off"
          spellCheck={false}
          autoCapitalize={taxCode ? "characters" : "words"}
          className={cn(
            "mt-1.5",
            taxCode &&
              "font-mono text-lg tracking-[0.06em] uppercase placeholder:font-sans placeholder:text-base placeholder:tracking-normal placeholder:normal-case",
          )}
        />
        <p
          id={`${id}-hint`}
          role={error ? "alert" : undefined}
          className={cn(
            "mt-1.5 text-[0.8125rem] leading-5",
            error ? "font-medium text-danger" : "text-ink-3",
          )}
        >
          {error ??
            (taxCode
              ? "Data, luogo di nascita e sesso si compilano dal codice."
              : "Vale per tutti i quadri di questa persona.")}
        </p>
      </Upper>
      <TearOff>
        <Main type="submit" keys="↵" loading={pending}>
          {!empty ? "Salva e copia" : field.state === "read" ? "Fatto, avanti" : "Avanti"}
        </Main>
        {onCancel && (
          <Button type="button" variant="ghost" className="h-11 px-3" onClick={onCancel}>
            Annulla
          </Button>
        )}
      </TearOff>
    </form>
  );
}
