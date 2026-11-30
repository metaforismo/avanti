"use client";

import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  Check,
  Download,
  FileText,
  Image as ImageIcon,
  RotateCcw,
  X,
} from "lucide-react";
import { plural } from "@avanti/core/plural";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type {
  CaseDossier,
  ChecklistItem,
  DocumentSummary,
  ReviewChecklistItemRequest,
} from "@avanti/contracts";
import { Button } from "@/components/ui/button";
import { SectionHeader } from "@/components/ui/page-header";
import { Pill } from "@/components/ui/pill";
import { CHECKLIST_STATUS, DECIDED, formatBytes } from "@/lib/console/labels";
import { useChanged } from "@/components/ui/use-changed";
import { documentReading, type Reading } from "@/lib/console/readings";
import { cn } from "@/lib/cn";
import type { DossierActions } from "./dossier-view";

/** The first file still waiting for a decision: the viewer then walks through the others. */
export function firstDocumentToCheck(dossier: CaseDossier): DocumentSummary | undefined {
  if (dossier.status === "closed" || dossier.status === "intake") return undefined;
  return dossier.documents.find((doc) => {
    const item = dossier.checklist.find((i) => i.id === doc.checklistItemId);
    return item !== undefined && !DECIDED.has(item.status);
  });
}

export function ChecklistSection({
  dossier,
  actions,
}: {
  dossier: CaseDossier;
  actions: DossierActions;
}) {
  const groups = new Map<string, { title: string; items: ChecklistItem[] }>();
  for (const item of dossier.checklist) {
    const key = item.memberId ?? "nucleo";
    if (!groups.has(key))
      groups.set(key, { title: item.memberName ?? "Nucleo familiare", items: [] });
    groups.get(key)!.items.push(item);
  }
  const verified = dossier.checklist.filter(
    (i) => i.status === "verified" || i.status === "waived",
  ).length;
  const unmatched = dossier.documents.filter((d) => !d.checklistItemId);
  const readOnly = dossier.status === "closed" || dossier.status === "intake";
  const firstToCheck = firstDocumentToCheck(dossier);

  return (
    // Focusable: the document viewer returns the keyboard here when its opener is gone.
    <section
      id="checklist-section"
      aria-labelledby="checklist-title"
      tabIndex={-1}
      className="outline-none"
    >
      <SectionHeader
        id="checklist-title"
        title="Documenti"
        actions={
          <>
            <p className="tabular text-sm text-ink-3">
              {verified} di {dossier.checklist.length}{" "}
              {dossier.checklist.length === 1 ? "verificato" : "verificati"}
            </p>
            {firstToCheck && (
              <Button
                variant="secondary"
                size="sm"
                aria-keyshortcuts="V"
                title="Scorciatoia: V"
                onClick={() => actions.openDocument(firstToCheck)}
              >
                Controlla uno per uno
                <ArrowRight className="rtl-flip size-4" aria-hidden />
              </Button>
            )}
            {/* Quieter while there is still something to check: verifying comes first. */}
            <ArchiveButton archive={actions.archive} quiet={firstToCheck !== undefined} />
          </>
        }
      />
      {readOnly && dossier.status === "intake" && (
        <p className="mt-2 text-sm text-ink-3">
          Il cittadino sta ancora compilando: potrai verificare dopo l&apos;invio.
        </p>
      )}

      <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-6">
        {[...groups.entries()].map(([key, group]) => (
          <div key={key}>
            <h3 className="mb-2 text-sm font-semibold text-ink-2">{group.title}</h3>
            <ul className="divide-y divide-line overflow-hidden rounded-md border border-line bg-surface">
              {group.items.map((item) => (
                <ChecklistRow
                  key={item.id}
                  item={item}
                  dossier={dossier}
                  actions={actions}
                  readOnly={readOnly}
                />
              ))}
            </ul>
          </div>
        ))}

        {unmatched.length > 0 && (
          <div>
            <h3 className="mb-2 text-sm font-semibold text-ink-2">Documenti non abbinati</h3>
            <ul className="flex flex-wrap gap-2 rounded-md border border-line bg-surface p-3">
              {unmatched.map((doc) => (
                <li key={doc.id} className="max-w-full min-w-0">
                  <DocChip
                    doc={doc}
                    earlierRejection
                    reading={documentReading(doc, undefined)}
                    onClick={() => actions.openDocument(doc)}
                  />
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}

const LARGE_ARCHIVE = 50_000_000;
// A row with many files repeats a warning per file: the first ones say what kind, the rest wait.
const FINDINGS_SHOWN = 2;
/** Past this length a warning likely runs over its two lines: offer the full text. */
const LONG_FINDING = 140;

/** What the ZIP will hold, said before the download so nobody is surprised by what is missing. */
function archiveSummary({ plan }: DossierActions["archive"]) {
  const parts = [
    `${plural("it", plan.entries.length, { one: "{n} documento", other: "{n} documenti" })} in un file ZIP (${formatBytes(plan.totalBytes)}), nell'ordine del fascicolo`,
  ];
  if (plan.unverified)
    parts.push(
      plural("it", plan.unverified, {
        one: "{n} non ancora verificato",
        other: "{n} non ancora verificati",
      }),
    );
  if (plan.excluded)
    parts.push(
      plural("it", plan.excluded, {
        one: "Escluso {n} rifiutato o non necessario",
        other: "Esclusi {n} rifiutati o non necessari",
      }),
    );
  if (plan.totalBytes > LARGE_ARCHIVE)
    parts.push("È un file grande: con una connessione lenta può richiedere qualche minuto");
  return `${parts.join(". ")}.`;
}

function ArchiveButton({ archive, quiet }: { archive: DossierActions["archive"]; quiet: boolean }) {
  const id = useId();
  if (!archive.plan.entries.length) return null;
  const summary = archiveSummary(archive);
  return (
    <>
      <Button
        variant={quiet ? "ghost" : "secondary"}
        size="sm"
        loading={archive.pending}
        title={summary}
        aria-describedby={id}
        onClick={() => void archive.download()}
      >
        <Download className="size-4" aria-hidden />
        Scarica tutti
      </Button>
      <span id={id} hidden>
        {summary}
      </span>
    </>
  );
}

function ChecklistRow({
  item,
  dossier,
  actions,
  readOnly,
}: {
  item: ChecklistItem;
  dossier: CaseDossier;
  actions: DossierActions;
  readOnly: boolean;
}) {
  const [rejecting, setRejecting] = useState(false);
  const [allFindings, setAllFindings] = useState(false);
  const docs = dossier.documents.filter((d) => d.checklistItemId === item.id);
  const findings = dossier.findings.filter(
    (f) =>
      f.checklistItemId === item.id &&
      f.code !== "checklist.missing" &&
      (f.severity === "blocker" || f.severity === "warning"),
  );
  // A missing optional document doesn't block the case: it shouldn't look like an error.
  const status =
    item.status === "missing" && !item.required
      ? { label: "Non caricato", tone: "muted" as const }
      : CHECKLIST_STATUS[item.status];
  const busy = actions.pending === `review:${item.id}`;
  const statusChanged = useChanged(item.status);
  const decided = DECIDED.has(item.status);
  // Deciding swaps the row's controls: the keyboard moves to the replacement (undo, or the
  // decision again after an undo) instead of falling back to <body>.
  const undoRef = useRef<HTMLButtonElement>(null);
  const decideRef = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    (decided ? undoRef : decideRef).current?.focus();
  }, [decided]);
  async function decide(input: ReviewChecklistItemRequest) {
    refocus.current = true;
    const result = await actions.review(item.id, input);
    if (!result) refocus.current = false;
    return result;
  }
  // A required document still missing is red once, in «Da guardare», where the case is decided.
  // Here, in the list, it is an empty dashed ring: something still to come, not an alarm.
  const pill =
    item.status === "missing" && item.required ? (
      <span
        key={item.status}
        className="inline-flex items-center gap-1.5 text-[0.8125rem] text-ink-3 sm:justify-self-start"
      >
        <span
          aria-hidden
          className="size-4 shrink-0 rounded-full border-[1.5px] border-dashed border-line-field"
        />
        Mancante
      </span>
    ) : (
      <Pill
        key={item.status}
        tone={status.tone}
        className={cn("sm:justify-self-start", statusChanged && "animate-pop")}
      >
        {status.label}
      </Pill>
    );

  async function reject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const note = String(new FormData(event.currentTarget).get("note") ?? "").trim();
    if (await decide({ decision: "rejected", note: note || undefined })) setRejecting(false);
  }

  return (
    <li id={`item-${item.id}`} className="scroll-mt-24 px-4 py-3.5 target:bg-marker-soft/50">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-60">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold">{item.title}</p>
            {!item.required && <span className="text-[0.8125rem] text-ink-3">facoltativo</span>}
          </div>
          {/* The item's own warnings read as notes, not as the loudest block of the page: the
              colour is in the icon, the text stays ink, two lines at most until asked. */}
          {(allFindings ? findings : findings.slice(0, FINDINGS_SHOWN)).map((finding) => {
            const Icon = finding.severity === "blocker" ? AlertOctagon : AlertTriangle;
            return (
              <p key={finding.id} className="mt-1 flex gap-1.5 text-sm text-ink-2">
                <Icon
                  className={cn(
                    "mt-0.5 size-3.5 shrink-0",
                    finding.severity === "blocker" ? "text-danger" : "text-warn",
                  )}
                  aria-label={finding.severity === "blocker" ? "Bloccante" : "Avviso"}
                />
                <span className={cn("min-w-0", !allFindings && "line-clamp-2")}>
                  {finding.message}
                </span>
              </p>
            );
          })}
          {(findings.length > FINDINGS_SHOWN ||
            findings.some((finding) => finding.message.length > LONG_FINDING)) && (
            <button
              type="button"
              aria-expanded={allFindings}
              onClick={() => setAllFindings((v) => !v)}
              className="ms-5 mt-1 rounded-xs text-sm font-medium text-ink-3 hover:text-ink"
            >
              {allFindings
                ? "Mostra meno"
                : findings.length > FINDINGS_SHOWN
                  ? `e ${plural("it", findings.length - FINDINGS_SHOWN, { one: "un altro avviso", other: "altri {n} avvisi" })}`
                  : "Mostra tutto"}
            </button>
          )}
          {item.note && <p className="mt-1 text-sm text-ink-2">Nota: {item.note}</p>}
          {docs.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {docs.map((doc) => (
                <DocChip
                  key={doc.id}
                  doc={doc}
                  // On a rejected item every file is; the mark matters once a replacement came.
                  earlierRejection={item.status !== "rejected"}
                  reading={documentReading(doc, item)}
                  onClick={() => actions.openDocument(doc)}
                />
              ))}
            </div>
          )}
        </div>
        {/* Fixed columns from sm: statuses line up down the list and read like a table column,
            whatever actions each row offers. A decision and its undo are one unit: the undo
            sits right after the status instead of out in the actions column. */}
        <div
          className={cn(
            "flex items-center gap-1.5",
            !readOnly && "sm:grid sm:grid-cols-[7rem_minmax(10.5rem,auto)] sm:gap-2",
          )}
        >
          {decided && !readOnly ? (
            <div className="flex items-center gap-1.5 sm:col-span-2">
              {pill}
              <Button
                ref={undoRef}
                variant="ghost"
                size="icon-sm"
                // 44px hit area around the 32px icon, without making the row taller.
                className="after:absolute after:-inset-1.5"
                aria-label={`Annulla la decisione su ${item.title}`}
                title="Annulla decisione"
                loading={busy}
                onClick={() => void decide({ decision: "reset" })}
              >
                <RotateCcw className="size-4" aria-hidden />
              </Button>
            </div>
          ) : (
            <>
              {pill}
              {!readOnly && (
                <div className="flex items-center gap-1.5 sm:justify-end">
                  {docs.length > 0 ? (
                    <>
                      <Button
                        ref={decideRef}
                        variant="secondary"
                        size="sm"
                        loading={busy && !rejecting}
                        onClick={() => void decide({ decision: "verified" })}
                      >
                        <Check className="size-4 text-ok" aria-hidden />
                        Verifica
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setRejecting((v) => !v)}
                        aria-expanded={rejecting}
                      >
                        Rifiuta
                      </Button>
                    </>
                  ) : (
                    <Button
                      ref={decideRef}
                      variant="ghost"
                      size="sm"
                      loading={busy}
                      title="Segna la voce come non necessaria per questo nucleo"
                      onClick={() =>
                        void decide({
                          decision: "waived",
                          note: "Non necessario per questo nucleo",
                        })
                      }
                    >
                      Non serve
                    </Button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
      {rejecting && (
        <form
          onSubmit={reject}
          className="mt-3 flex animate-fade-in flex-wrap gap-2 rounded-md bg-paper p-3"
        >
          <label htmlFor={`note-${item.id}`} className="sr-only">
            Motivo per il cittadino, in italiano: viene tradotto nella sua lingua
          </label>
          <input
            id={`note-${item.id}`}
            name="note"
            autoFocus
            maxLength={500}
            placeholder="es. Manca il retro della carta d'identità…"
            className="h-9 min-w-0 flex-1 basis-64 rounded-sm bg-surface px-3 text-sm ring-1 ring-line-strong ring-inset focus:ring-2 focus:ring-stamp focus:outline-none"
          />
          <Button type="submit" size="sm" variant="danger" loading={busy}>
            Rifiuta documento
          </Button>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label="Annulla"
            onClick={() => setRejecting(false)}
          >
            <X className="size-4" />
          </Button>
        </form>
      )}
    </li>
  );
}

const REUSE = {
  valido: { label: "riusato", tone: "text-ok" },
  da_aggiornare: { label: "da aggiornare", tone: "text-danger" },
  da_verificare: { label: "da verificare", tone: "text-warn" },
} as const;

/**
 * How sure the type on a chip is. Only a type read from the analysis needs qualifying: a chip
 * showing the file name claims nothing. Without AI the type comes from the file name alone.
 */
function recognition(doc: DocumentSummary) {
  const analysis = doc.analysis;
  if (!analysis?.detectedLabel || analysis.confidence >= 0.6) return null;
  return analysis.engine === "heuristic"
    ? {
        label: "dal nome file",
        detail: "Tipo dedotto dal nome del file, senza AI: controlla a vista",
      }
    : {
        label: "incerto",
        detail: `Tipo riconosciuto dall'AI con certezza ${Math.round(analysis.confidence * 100)}%: controlla a vista`,
      };
}

function DocChip({
  doc,
  earlierRejection = false,
  reading,
  onClick,
}: {
  doc: DocumentSummary;
  earlierRejection?: boolean;
  /** Avanti read the type: highlighted until an operator verifies it, then a tick. */
  reading: Reading | null;
  onClick: () => void;
}) {
  const Icon = doc.mimeType.startsWith("image/") ? ImageIcon : FileText;
  const name = doc.analysis?.detectedLabel ?? doc.fileName;
  const guess = recognition(doc);
  // Carried over from an earlier practice of the same family, with its check.
  const reuse = doc.reuse;
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex max-w-full items-center gap-1.5 rounded-sm bg-paper px-2 py-1 text-sm text-ink-2 ring-1 ring-line transition-colors duration-100 ring-inset hover:bg-sunk hover:text-ink"
    >
      <Icon className="size-3.5 shrink-0" aria-hidden />
      <span
        dir="auto"
        className={cn("truncate", reading && "console-reading text-ink")}
        data-confirmed={reading === "confirmed" || undefined}
        title={name === doc.fileName ? name : `${name} (${doc.fileName})`}
      >
        {name}
      </span>
      {reading === "confirmed" && <Check className="size-3.5 shrink-0 text-stamp" aria-hidden />}

      {guess && (
        <span className="shrink-0 text-[0.8125rem] text-warn" title={guess.detail}>
          <span aria-hidden>· </span>
          {guess.label}
          <span className="sr-only">: {guess.detail}</span>
        </span>
      )}
      {earlierRejection && doc.rejectedAt && (
        <span
          className="shrink-0 text-[0.8125rem] font-semibold text-danger"
          title="Resta nel fascicolo ma non entra nello ZIP dei documenti."
        >
          <span aria-hidden>· </span>
          rifiutato in precedenza
          <span className="sr-only">
            : resta nel fascicolo ma non entra nello ZIP dei documenti
          </span>
        </span>
      )}
      {reuse && (
        <span
          className={`shrink-0 text-[0.8125rem] font-semibold ${REUSE[reuse.status].tone}`}
          title={reuse.reason}
        >
          <span aria-hidden>· </span>
          {REUSE[reuse.status].label}
          <span className="sr-only">: {reuse.reason}</span>
        </span>
      )}
      {/* Last, after what qualifies the name: «Documento d’identità, dal nome file, letto da
          Avanti, da confermare». */}
      {reading && (
        <span className="sr-only">
          {reading === "confirmed"
            ? ", letto da Avanti e confermato"
            : ", letto da Avanti, da confermare"}
        </span>
      )}
    </button>
  );
}
