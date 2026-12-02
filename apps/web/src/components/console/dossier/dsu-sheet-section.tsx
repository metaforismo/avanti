"use client";

import { Check, ChevronDown, ExternalLink, FileSearch, Pencil, Sparkles, X } from "lucide-react";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { parseTaxCode, taxCodeErrors } from "@avanti/core/codice-fiscale";
import type {
  CaseDossier,
  DsuPrefill,
  DsuPrefillField,
  DsuRow,
  DsuSection,
} from "@avanti/contracts";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Input } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { Pill } from "@/components/ui/pill";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { MISSING } from "@/components/ui/missing";
import { cn } from "@/lib/cn";
import { spreadsheetRows } from "@/lib/console/spreadsheet-safe";
import { useResource } from "@/lib/console/use-resource";
import type { DossierActions } from "./dossier-view";

/**
 * The dossier laid out like the DSU form, so the operator can copy it into the CAF's software
 * field by field. Collapsed, except for cases ready to be filed: that's when it is needed.
 */
export function DsuSheetSection({
  dossier,
  actions,
}: {
  dossier: CaseDossier;
  actions: DossierActions;
}) {
  const [opened, setOpened] = useState(dossier.status === "ready");
  if (dossier.practice?.id !== "isee_ordinario") return null;

  return (
    <details
      open={opened}
      onToggle={(event) => setOpened(event.currentTarget.open)}
      className="group rounded-md border border-line bg-surface"
    >
      <summary className="flex cursor-pointer list-none items-center gap-3 rounded-lg px-5 py-4 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">
          <span className="block text-lg font-semibold">Prospetto DSU</span>
          <span className="block text-sm text-ink-3">
            I dati nell&apos;ordine del modello, pronti da copiare nel gestionale.
          </span>
        </span>
        <ChevronDown
          className="size-5 shrink-0 text-ink-3 transition-transform duration-200 group-open:rotate-180"
          aria-hidden
        />
      </summary>
      {opened && <SheetBody dossier={dossier} actions={actions} />}
    </details>
  );
}

const VIEWS = {
  all: { label: "Tutto", keep: () => true },
  copy: { label: "Da copiare", keep: (row: DsuRow) => row.value !== null },
  check: {
    label: "Da controllare",
    keep: (row: DsuRow) =>
      row.source.kind === "document" ||
      row.source.kind === "missing" ||
      // A value read from the fiscal code that disagrees with the citizen's answers.
      (row.source.kind === "tax_code" && !!row.note),
  },
} as const;
type View = keyof typeof VIEWS;
const VIEW_OPTIONS = (Object.keys(VIEWS) as View[]).map((key) => ({
  value: key,
  label: VIEWS[key].label,
}));

function SheetBody({ dossier, actions }: { dossier: CaseDossier; actions: DossierActions }) {
  // While typing into the software the operator wants either the values or what to look up.
  const [view, setView] = useState<View>("all");
  // Values the AI read from the documents; each one becomes a value only once confirmed.
  const prefill = useResource<DsuPrefill>(
    // Keyed by version: a decision or a new upload changes what is left to confirm.
    dossier.dsuSheet
      ? `/api/cases/${encodeURIComponent(dossier.id)}/ai/dsu-prefill?v=${encodeURIComponent(dossier.updatedAt)}`
      : null,
  );
  const proposals = prefill.data?.fields ?? [];
  if (!dossier.dsuSheet) {
    return (
      <p className="border-t border-line px-5 py-4 text-ink-2">
        Il prospetto è disponibile per l&apos;ISEE ordinario quando la pratica è classificata.
      </p>
    );
  }

  const data = dossier.dsuSheet;
  const sections = data.sections
    .map((section) => ({ ...section, rows: section.rows.filter(VIEWS[view].keep) }))
    .filter((section) => section.rows.length > 0);
  return (
    <div className="grid gap-5 border-t border-line px-5 py-5">
      <div className="grid gap-2 text-sm text-ink-2">
        <p>
          Modello DSU {data.modelYear}, dichiarazione {data.declarationYear}, redditi e patrimoni{" "}
          {data.referenceYear}.{" "}
          <a
            href={data.modelUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-6 items-center gap-1 font-semibold text-stamp underline underline-offset-4"
          >
            Modello ufficiale
            <ExternalLink className="size-3.5" aria-hidden />
          </a>
        </p>
        {data.notes.map((note) => (
          <p key={note}>{note}</p>
        ))}
        <p className="flex flex-wrap gap-x-4 gap-y-1">
          <Legend tone="answer">risposta del cittadino</Legend>
          <Legend tone="operator">inserito dall&apos;operatore</Legend>
          <Legend tone="tax_code">ricavato dal codice fiscale</Legend>
          <Legend tone="document">da leggere nel documento</Legend>
          <Legend tone="missing">manca</Legend>
          <Legend tone="caf">a cura del CAF</Legend>
        </p>
      </div>
      <SegmentedControl label="Mostra" value={view} onChange={setView} options={VIEW_OPTIONS} />
      {proposals.length > 0 && (
        <Notice tone="info" icon={Sparkles}>
          {proposals.length === 1
            ? "L'AI ha letto un importo nei documenti."
            : `L'AI ha letto ${proposals.length} importi nei documenti.`}{" "}
          Controllali sul file e conferma: solo i valori confermati entrano nel prospetto.
        </Notice>
      )}
      {sections.length === 0 && <p className="text-ink-2">Niente in questa vista.</p>}
      {sections.map((section) => (
        <SheetSection
          key={`${section.module}-${section.quadro}-${section.memberId ?? ""}-${section.instanceId ?? ""}`}
          section={section}
          dossier={dossier}
          actions={actions}
          proposals={proposals}
        />
      ))}
    </div>
  );
}

function SheetSection({
  section,
  dossier,
  actions,
  proposals,
}: {
  section: DsuSection;
  dossier: CaseDossier;
  actions: DossierActions;
  proposals: DsuPrefillField[];
}) {
  const sectionId = `${section.quadro}:${section.memberId ?? "household"}:${section.instanceId ?? "main"}`;
  // Tab-separated pairs paste into a spreadsheet next to the software; values come from the
  // citizen, so they are neutralized against formula injection.
  const values = section.rows.flatMap((row) =>
    row.value === null ? [] : [[row.label, row.value] as [string, string]],
  );
  // With a single value the row's own button already does it.
  const copyable = values.length > 1 ? spreadsheetRows(values) : "";

  return (
    // Not a landmark: one sheet repeats «Quadro FC2» per account and per person, and landmarks
    // must have unique names. The heading inside names the block.
    <section className="rounded-md border border-line">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-paper px-4 py-2.5">
        <Pill tone="neutral">
          {section.module} · quadro {section.quadro}
        </Pill>
        <h3 className="min-w-0 flex-1 font-semibold">
          {section.title}
          {section.memberName && (
            <span className="font-normal text-ink-2"> · {section.memberName}</span>
          )}
        </h3>
        {copyable && (
          // Several lines of tab-separated pairs: a one-line fallback field would flatten them,
          // and the values are on screen anyway.
          <CopyButton
            value={copyable}
            variant="ghost"
            size="sm"
            aria-label={`Copia il quadro ${section.quadro}`}
            showValueOnFailure={false}
            labels={{
              copy: "Copia il quadro",
              copied: "Copiato",
              failed: "Copia non riuscita: copia i valori a mano.",
            }}
          />
        )}
        {section.note && <p className="basis-full text-sm text-ink-2">{section.note}</p>}
      </header>
      <dl className="divide-y divide-line">
        {section.rows.map((row, index) => (
          <SheetRow
            key={`${row.label}-${index}`}
            row={row}
            dossier={dossier}
            actions={actions}
            editable={
              // The member's identity is typed once, in quadro A: FC1 repeats the same values.
              section.quadro === "A" && section.memberId
                ? editableField(row, section.memberId, section.memberName ?? "")
                : null
            }
            proposal={
              row.value === null
                ? proposals.find((p) => p.sectionId === sectionId && p.label === row.label)
                : undefined
            }
          />
        ))}
      </dl>
    </section>
  );
}

type Editable = { field: "taxCode" | "lastName"; memberId: string; memberName: string };

/** The fiscal code always; the surname when the citizen did not give it (or the operator did). */
function editableField(row: DsuRow, memberId: string, memberName: string): Editable | null {
  if (row.label === "Codice fiscale") return { field: "taxCode", memberId, memberName };
  if (row.label === "Cognome" && (row.value === null || row.source.kind === "operator"))
    return { field: "lastName", memberId, memberName };
  return null;
}

const SOURCE_LABEL: Partial<Record<DsuRow["source"]["kind"], string>> = {
  answer: "risposta del cittadino",
  operator: "inserito dall'operatore",
  tax_code: "ricavato dal codice fiscale",
};

function SheetRow({
  row,
  dossier,
  actions,
  proposal,
  editable,
}: {
  row: DsuRow;
  dossier: CaseDossier;
  actions: DossierActions;
  proposal?: DsuPrefillField;
  editable: Editable | null;
}) {
  const [editing, setEditing] = useState(false);
  const document =
    row.source.kind === "document"
      ? dossier.documents.find(
          (doc) => doc.id === (row.source as { documentId: string }).documentId,
        )
      : undefined;
  const editor =
    editable && (editing || row.value === null) ? (
      <MemberFieldEditor
        editable={editable}
        initial={
          row.value ??
          // A stored code that does not check out: shown so the operator corrects one character.
          (editable.field === "taxCode"
            ? dossier.household.find((member) => member.id === editable.memberId)?.taxCode
            : undefined) ??
          ""
        }
        actions={actions}
        onDone={row.value === null ? undefined : () => setEditing(false)}
        hint={
          row.value === null && row.source.kind === "document" && document
            ? `Lo trovi in ${document.analysis?.detectedLabel ?? document.fileName}.`
            : undefined
        }
        onOpenDocument={document ? () => actions.openDocument(document) : undefined}
      />
    ) : null;

  return (
    <div className="grid gap-1 px-4 py-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] sm:items-center sm:gap-4">
      <dt className="text-sm text-ink-2">
        {row.label}
        {row.note && <span className="mt-0.5 block text-[0.8125rem] text-ink-3">{row.note}</span>}
      </dt>
      <dd className="flex min-w-0 items-center gap-2">
        {editor ? (
          editor
        ) : row.value !== null ? (
          <>
            <span className={cn("size-2 shrink-0 rounded-full", TONES[toneOf(row)])} aria-hidden />
            <span className="min-w-0 flex-1 font-semibold text-ink tabular-nums">
              <span className="block">{row.value}</span>
              {row.source.kind === "document" ? (
                <span className="mt-0.5 block text-[0.8125rem] font-normal text-ink-3">
                  Letto dal documento, confermato
                  {row.source.page ? ` · pagina ${row.source.page}` : ""}
                </span>
              ) : row.source.kind === "answer" ? (
                <span className="sr-only">, {SOURCE_LABEL.answer}</span>
              ) : (
                <span className="mt-0.5 block text-[0.8125rem] font-normal text-ink-3">
                  {SOURCE_LABEL[row.source.kind]}
                </span>
              )}
            </span>
            {editable && (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Modifica ${row.label.toLowerCase()} di ${editable.memberName}`}
                disabled={actions.pending !== null}
                onClick={() => setEditing(true)}
              >
                <Pencil className="size-3.5" aria-hidden />
              </Button>
            )}
            <CopyButton
              value={row.value}
              iconOnly
              // The value is on screen and selectable: no need to repeat it in a fallback field.
              showValueOnFailure={false}
              labels={{
                copy: `Copia ${row.label}`,
                copied: `Copiato: ${row.label}`,
                failed: "Copia non riuscita: seleziona il valore e copialo a mano.",
              }}
            />
          </>
        ) : proposal ? (
          <PrefillProposal proposal={proposal} dossier={dossier} actions={actions} />
        ) : row.source.kind === "document" ? (
          <Tag tone="document">
            {document ? (
              <button
                type="button"
                onClick={() => actions.openDocument(document)}
                className="inline-flex min-h-6 items-start gap-1.5 py-0.5 text-start font-semibold text-stamp underline underline-offset-4"
              >
                <FileSearch className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                Apri {document.analysis?.detectedLabel ?? document.fileName}
              </button>
            ) : (
              "Da leggere nel documento"
            )}
          </Tag>
        ) : row.source.kind === "missing" ? (
          <Tag tone="missing">Manca</Tag>
        ) : (
          <Tag tone="caf">A cura del CAF</Tag>
        )}
      </dd>
    </div>
  );
}

const amount = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });

/** An AI reading waiting for the operator: the value, where it comes from, confirm or discard. */
function PrefillProposal({
  proposal,
  dossier,
  actions,
}: {
  proposal: DsuPrefillField;
  dossier: CaseDossier;
  actions: DossierActions;
}) {
  const document = dossier.documents.find((doc) => doc.id === proposal.documentId);
  const busy = actions.pending === `prefill:${proposal.fieldId}`;
  const value = typeof proposal.value === "number" ? amount.format(proposal.value) : proposal.value;
  return (
    <div className="min-w-0 flex-1 rounded-sm bg-stamp-wash px-3 py-2 ring-1 ring-stamp/15">
      <p className="flex flex-wrap items-baseline gap-x-2">
        {/* Read by Avanti, not confirmed: the highlighter, as on the documents. */}
        <span className="console-reading font-semibold text-ink tabular-nums">{value}</span>
        <span className="inline-flex items-center gap-1 text-[0.8125rem] text-stamp">
          <Sparkles className="size-3" aria-hidden />
          letto dall&apos;AI, da confermare
        </span>
      </p>
      <p className="mt-0.5 text-[0.8125rem] text-ink-2">
        {document ? (
          <button
            type="button"
            onClick={() => actions.openDocument(document)}
            className="font-semibold text-stamp underline underline-offset-2"
          >
            {document.analysis?.detectedLabel ?? document.fileName}
            {proposal.page ? `, pagina ${proposal.page}` : ""}
          </button>
        ) : (
          "Documento non più disponibile"
        )}
        {proposal.note && <span className="block">{proposal.note}</span>}
      </p>
      <div className="mt-2 flex gap-2">
        <Button
          size="sm"
          loading={busy}
          disabled={actions.pending !== null && !busy}
          onClick={() => void actions.decidePrefill(proposal.fieldId, "accept")}
        >
          <Check className="size-4" aria-hidden />
          Conferma
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={actions.pending !== null}
          onClick={() => void actions.decidePrefill(proposal.fieldId, "reject")}
        >
          <X className="size-4" aria-hidden />
          Scarta
        </Button>
      </div>
    </div>
  );
}

const TONES = {
  answer: "bg-ok",
  operator: "bg-ink",
  // Hollow: a value worked out by Avanti, not one anybody wrote down.
  tax_code: "ring-[1.5px] ring-ink-2 ring-inset",
  document: "bg-stamp",
  missing: MISSING.operator.dot,
  caf: "bg-ink-3",
} as const;
const toneOf = (row: DsuRow): keyof typeof TONES => row.source.kind;

/**
 * Typed once per member, in quadro A: the fiscal code (checked here, digit by digit, before it
 * leaves the browser; the server checks it again) or a missing surname. Never logged.
 */
function MemberFieldEditor({
  editable,
  initial,
  actions,
  onDone,
  hint,
  onOpenDocument,
}: {
  editable: Editable;
  initial: string;
  actions: DossierActions;
  onDone?: () => void;
  hint?: string;
  onOpenDocument?: () => void;
}) {
  const [text, setText] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();
  const key = `member:${editable.memberId}`;
  const busy = actions.pending === key;
  const taxCode = editable.field === "taxCode";
  const label = taxCode ? "Codice fiscale" : "Cognome";

  async function submit(event: FormEvent) {
    event.preventDefault();
    const value = text.trim();
    if (!value && !initial) {
      setError(taxCode ? "Scrivi il codice fiscale." : "Scrivi il cognome.");
      return;
    }
    if (value && taxCode) {
      const result = parseTaxCode(value, new Date().toISOString().slice(0, 10));
      if (!result.ok) {
        setError(taxCodeErrors[result.error]);
        return;
      }
    }
    // An emptied field removes the value: the operator corrects a mistake, not only adds.
    const saved = await actions.updateMember(editable.memberId, {
      [editable.field]: value || null,
    });
    if (saved) onDone?.();
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="grid min-w-0 flex-1 gap-1.5">
      <div className="flex min-w-0 items-center gap-2">
        <Input
          value={text}
          onChange={(event) => {
            setText(taxCode ? event.target.value.toUpperCase() : event.target.value);
            setError(null);
          }}
          aria-label={`${label} di ${editable.memberName}`}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          placeholder={taxCode ? "16 caratteri" : "Come sul documento"}
          maxLength={taxCode ? 24 : 80}
          autoComplete="off"
          spellCheck={false}
          autoCapitalize={taxCode ? "characters" : "words"}
          // The operator copies from a card held in the other hand: big enough to check twice.
          className={cn(
            "h-8 min-w-0 flex-1 text-sm",
            taxCode &&
              "font-mono tracking-[0.08em] uppercase placeholder:font-sans placeholder:tracking-normal placeholder:normal-case",
          )}
        />
        <Button
          type="submit"
          size="sm"
          variant="secondary"
          loading={busy}
          disabled={actions.pending !== null && !busy}
        >
          Salva
        </Button>
        {onDone && (
          <Button type="button" size="sm" variant="ghost" onClick={onDone} disabled={busy}>
            Annulla
          </Button>
        )}
      </div>
      {error ? (
        <p id={errorId} className="text-[0.8125rem] font-medium text-danger">
          {error}
        </p>
      ) : hint ? (
        <p className="text-[0.8125rem] text-ink-3">
          {onOpenDocument ? (
            <button
              type="button"
              onClick={onOpenDocument}
              className="inline-flex min-h-6 items-center gap-1 font-semibold text-stamp underline underline-offset-2"
            >
              <FileSearch className="size-3.5" aria-hidden />
              {hint}
            </button>
          ) : (
            hint
          )}
        </p>
      ) : taxCode && !initial ? (
        <p className="text-[0.8125rem] text-ink-3">
          Data, luogo di nascita e sesso si compilano dal codice.
        </p>
      ) : null}
    </form>
  );
}

function Legend({ tone, children }: { tone: keyof typeof TONES; children: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={cn("size-2 rounded-full", TONES[tone])} aria-hidden />
      {children}
    </span>
  );
}

function Tag({
  tone,
  children,
}: {
  tone: Exclude<keyof typeof TONES, "answer">;
  children: ReactNode;
}) {
  return (
    <span className="inline-flex items-center gap-2 text-sm text-ink-2">
      <span className={cn("size-2 shrink-0 rounded-full", TONES[tone])} aria-hidden />
      {children}
    </span>
  );
}
