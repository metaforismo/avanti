"use client";

import { AlertTriangle, Check, ChevronDown, Copy, FileText } from "lucide-react";
import { useEffect, useRef } from "react";
import { CopyButton } from "@/components/ui/copy-button";
import { MISSING } from "@/components/ui/missing";
import { tally, type WorkField, type WorkSection } from "@/lib/console/dsu-workbench";
import { spreadsheetRows } from "@/lib/console/spreadsheet-safe";
import { cn } from "@/lib/cn";
import { proposalText, sourceText } from "./field-deck";

/**
 * The DSU in the model's order. One quadro open at a time, the one being typed: the others are
 * a line each with how far they are and what is missing, so the whole form is in view at once.
 * In a filtered view (`flat`) every quadro that has something is open.
 */
export function FieldList({
  sections,
  currentId,
  done,
  flat,
  onSelect,
  onCopy,
}: {
  sections: WorkSection[];
  currentId: string | null;
  done: ReadonlySet<string>;
  flat: boolean;
  onSelect: (field: WorkField) => void;
  onCopy: (field: WorkField) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    root.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest" });
  }, [currentId]);

  return (
    <div ref={root}>
      {sections.map((section, index) => {
        const { memberId } = section;
        // Quadri A and B first, then one person after the other, as in the model.
        const before = sections[index - 1];
        const heading =
          section.quadro.startsWith("FC") &&
          (!before?.quadro.startsWith("FC") || before.memberId !== memberId)
            ? (section.memberName ?? "Beni da attribuire")
            : null;
        const open = flat || section.fields.some((field) => field.id === currentId);
        return (
          <div key={section.id}>
            {heading && (
              <p
                dir="auto"
                className="border-t border-line px-4 pt-4 pb-1.5 text-[0.8125rem] font-semibold text-ink-2"
              >
                {heading}
              </p>
            )}
            <Quadro
              section={section}
              open={open}
              flat={flat}
              currentId={currentId}
              done={done}
              onSelect={onSelect}
              onCopy={onCopy}
            />
          </div>
        );
      })}
    </div>
  );
}

function Quadro({
  section,
  open,
  flat,
  currentId,
  done,
  onSelect,
  onCopy,
}: {
  section: WorkSection;
  open: boolean;
  flat: boolean;
  currentId: string | null;
  done: ReadonlySet<string>;
  onSelect: (field: WorkField) => void;
  onCopy: (field: WorkField) => void;
}) {
  const counts = tally(section.fields, done);
  const complete = counts.toDo > 0 && counts.done === counts.toDo;
  const first =
    section.fields.find((field) => !done.has(field.id) && field.state !== "none") ??
    section.fields[0];
  const bodyId = `quadro-${section.id.replace(/[^A-Za-z0-9]+/g, "-")}`;
  // Tab-separated pairs paste into a spreadsheet kept beside the software.
  const pairs = section.fields.flatMap((field) =>
    field.value === null ? [] : [[field.label, field.value] as [string, string]],
  );
  const heading = (
    <>
      <span
        aria-hidden
        className="w-9 shrink-0 font-mono text-[0.8125rem] font-semibold text-ink-2"
      >
        {section.quadro}
      </span>
      <span className="min-w-0 flex-1 truncate">
        <span className="sr-only">Quadro {section.quadro}, </span>
        {section.quadro === "A" && section.memberName ? (
          <span dir="auto">{section.memberName}</span>
        ) : (
          section.title
        )}
        {section.instance && (
          <span dir="auto" className="text-ink-3">
            {" · "}
            {section.instance}
          </span>
        )}
      </span>
      <Counts counts={counts} complete={complete} />
    </>
  );
  return (
    <section
      aria-label={`Quadro ${section.quadro}, ${section.title}${section.memberName ? `, ${section.memberName}` : ""}${section.instance ? `, ${section.instance}` : ""}`}
      className="border-t border-line"
    >
      <h3 className="text-sm font-medium">
        {flat ? (
          <span className="flex h-10 items-center gap-2 px-4">{heading}</span>
        ) : (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={open ? bodyId : undefined}
            onClick={() => first && onSelect(first)}
            className={cn(
              "flex h-10 w-full items-center gap-2 px-4 text-start transition-colors duration-100 max-lg:h-11",
              open ? "font-semibold" : "hover:bg-sunk/60",
            )}
          >
            {heading}
            <ChevronDown
              aria-hidden
              className={cn("size-4 shrink-0 text-ink-3", open && "rotate-180")}
            />
          </button>
        )}
      </h3>
      {open && (
        <div id={bodyId} className="pb-2">
          {!flat && (section.context.length > 0 || pairs.length > 1) && (
            <div className="flex items-start gap-3 ps-15 pe-3 pb-1.5">
              <dl className="flex min-w-0 flex-1 flex-wrap gap-x-4 gap-y-0.5 py-1.5 text-[0.8125rem] leading-5">
                {section.context.map((item) => (
                  <div key={item.label} className="flex min-w-0 gap-1.5">
                    <dt className="text-ink-3">{item.label}</dt>
                    <dd dir="auto" className="min-w-0 text-ink-2">
                      {item.value}
                    </dd>
                  </div>
                ))}
              </dl>
              {pairs.length > 1 && (
                <CopyButton
                  value={spreadsheetRows(pairs)}
                  variant="ghost"
                  size="sm"
                  className="h-8 px-2 text-[0.8125rem] text-ink-3"
                  aria-label={`Copia il quadro ${section.quadro} come tabella`}
                  showValueOnFailure={false}
                  labels={{
                    copy: "Tabella",
                    copied: "Copiata",
                    failed: "Copia non riuscita: copia i valori a mano.",
                  }}
                />
              )}
            </div>
          )}
          <ul>
            {section.fields.map((field) => (
              <FieldRow
                key={field.id}
                field={field}
                current={field.id === currentId}
                done={done.has(field.id)}
                onSelect={() => onSelect(field)}
                onCopy={() => onCopy(field)}
              />
            ))}
          </ul>
          {!flat && section.note && (
            <p className="ps-15 pe-4 pt-2 text-[0.8125rem] leading-[1.125rem] text-ink-3">
              {section.note}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

function Counts({ counts, complete }: { counts: ReturnType<typeof tally>; complete: boolean }) {
  return (
    <span className="flex shrink-0 items-center gap-2.5 text-[0.8125rem] font-normal">
      {counts.doubt > 0 && (
        <span className="inline-flex items-center gap-1 text-warn">
          <AlertTriangle className="size-3.5" aria-hidden />
          {counts.doubt}
          <span className="sr-only"> da controllare</span>
        </span>
      )}
      {counts.missing > 0 && (
        <span className={cn("inline-flex items-center gap-1.5", MISSING.operator.text)}>
          <MissingMark />
          {counts.missing}
          <span className="sr-only">{counts.missing === 1 ? " manca" : " mancano"}</span>
        </span>
      )}
      {counts.toDo > 0 && (
        <span className="tabular inline-flex min-w-10 items-center justify-end gap-1 text-ink-3">
          {complete && <Check className="size-3.5 text-ink" aria-hidden />}
          <span className={cn(complete && "font-semibold text-ink")}>
            {counts.done}/{counts.toDo}
          </span>
          <span className="sr-only"> fatti</span>
        </span>
      )}
    </span>
  );
}

const MissingMark = () => (
  <span
    aria-hidden
    className="size-2.5 shrink-0 rounded-full border-[1.5px] border-dashed border-danger"
  />
);

function FieldRow({
  field,
  current,
  done,
  onSelect,
  onCopy,
}: {
  field: WorkField;
  current: boolean;
  done: boolean;
  onSelect: () => void;
  onCopy: () => void;
}) {
  const quiet = field.state === "caf" || field.state === "none";
  return (
    <li className={cn("group relative flex items-stretch", current && "bg-stamp-wash")}>
      <button
        type="button"
        aria-current={current || undefined}
        data-field={field.id}
        data-state={field.state}
        data-done={done || undefined}
        onClick={onSelect}
        className={cn(
          "grid min-h-9 min-w-0 flex-1 scroll-my-12 grid-cols-[1.25rem_minmax(0,1fr)_minmax(0,1.1fr)] items-start gap-x-3 py-2 ps-7 text-start text-sm leading-5 max-lg:min-h-11",
          field.copy === null && "pe-4",
          !current && "transition-colors duration-100 hover:bg-sunk/60",
        )}
      >
        <span className="grid h-5 place-items-center">
          <Mark field={field} done={done} />
        </span>
        <span className={cn("min-w-0 text-pretty", quiet || done ? "text-ink-3" : "text-ink-2")}>
          {field.label}
        </span>
        <span className="min-w-0">
          <FieldValue field={field} done={done} />
        </span>
      </button>
      {field.copy !== null && (
        <button
          type="button"
          aria-label={`Copia ${field.label}`}
          onClick={onCopy}
          className="grid w-11 shrink-0 place-items-center text-ink-3 opacity-0 transition-opacity duration-100 group-hover:opacity-100 hover:text-ink focus-visible:opacity-100 pointer-coarse:opacity-100"
        >
          <Copy className="size-4" aria-hidden />
        </button>
      )}
    </li>
  );
}

function Mark({ field, done }: { field: WorkField; done: boolean }) {
  // A doubt stays a doubt after the copy: the tick alone would read as confirmed.
  if (field.state === "doubt") return <AlertTriangle className="size-4 text-warn" aria-hidden />;
  if (done) return <Check className="size-4 text-ink" aria-hidden />;
  if (field.state === "missing") return <MissingMark />;
  if (field.state === "read") return <FileText className="size-4 text-stamp" aria-hidden />;
  if (field.state === "ai") return <span aria-hidden className="h-2.5 w-4 rounded-xs bg-marker" />;
  if (field.state === "ready")
    return <span aria-hidden className="size-2 rounded-full bg-line-field" />;
  return null;
}

function FieldValue({ field, done }: { field: WorkField; done: boolean }) {
  switch (field.state) {
    case "missing":
      return <span className={MISSING.operator.text}>Manca</span>;
    case "caf":
      return <span className="text-ink-3">A cura del CAF</span>;
    case "none":
      return <span className="text-ink-3">Nessuno</span>;
    case "read":
      return (
        <span className={done ? "text-ink-3" : "text-stamp"}>
          {done ? "Letto nel documento" : "Nel documento"}
        </span>
      );
    default:
      return (
        <>
          <span
            dir="auto"
            translate="no"
            className={cn("block font-semibold tabular-nums", done ? "text-ink-2" : "text-ink")}
          >
            {field.state === "ai" ? (
              <span className="console-reading">{proposalText(field)}</span>
            ) : (
              (field.value ?? "Non ancora verificato")
            )}
          </span>
          <span className="block text-[0.8125rem] leading-[1.125rem] text-ink-3">
            {sourceText(field)}
            {done && <span className="sr-only">, copiato</span>}
          </span>
        </>
      );
  }
}
