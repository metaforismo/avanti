"use client";

import { ArrowRight, Check } from "lucide-react";
import Link from "next/link";
import { useMemo, type MouseEvent } from "react";
import type { Route } from "next";
import type { CaseDossier } from "@avanti/contracts";
import { Button } from "@/components/ui/button";
import { MISSING } from "@/components/ui/missing";
import { PANEL } from "@/components/ui/panel";
import { Tooltip } from "@/components/ui/tooltip";
import { useDsuProgress } from "@/lib/console/dsu-progress";
import {
  quadroSummaries,
  tally,
  workSections,
  type QuadroSummary,
} from "@/lib/console/dsu-workbench";
import { cn } from "@/lib/cn";

export const workbenchPath = (caseId: string, quadro?: string) =>
  `/console/pratiche/${encodeURIComponent(caseId)}/compila${quadro ? `?quadro=${quadro}` : ""}` as Route;

/**
 * The DSU at a glance on the dossier: which quadri can be typed and which still miss something.
 * The fields themselves are on the workbench, one key away.
 */
export function DsuSummary({
  dossier,
  mayLeave,
}: {
  dossier: CaseDossier;
  /** False when notes that failed to save would go with the page. */
  mayLeave: () => boolean;
}) {
  const progress = useDsuProgress(dossier.id);
  const sections = useMemo(() => workSections(dossier), [dossier]);
  if (!dossier.dsuSheet) return null;
  const done = new Set(progress.done);
  const total = tally(
    sections.flatMap((section) => section.fields),
    done,
  );
  const started = total.done > 0;
  const guard = (event: MouseEvent) => {
    if (!mayLeave()) event.preventDefault();
  };
  return (
    <section aria-labelledby="dsu-title" className={PANEL}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4">
        <div className="min-w-0 flex-1 basis-56">
          <h2 id="dsu-title" className="text-lg font-semibold">
            Prospetto DSU
          </h2>
          <p className="text-sm text-ink-3">
            {started
              ? `${total.done} di ${total.toDo} campi fatti da questo computer`
              : `${total.toDo} campi da portare nel gestionale`}
          </p>
        </div>
        <Tooltip label="Compila la DSU nel gestionale" keys={["C"]}>
          <Button asChild variant="tinted">
            <Link href={workbenchPath(dossier.id)} onClick={guard} aria-keyshortcuts="C">
              {started ? "Riprendi" : "Compila"}
              <ArrowRight className="rtl-flip size-4" aria-hidden />
            </Link>
          </Button>
        </Tooltip>
      </div>
      <ul className="grid border-t border-line px-2 py-2 sm:grid-cols-2 sm:gap-x-2">
        {quadroSummaries(sections, done).map((quadro) => (
          <li key={quadro.quadro}>
            <Link
              href={workbenchPath(dossier.id, quadro.quadro)}
              onClick={guard}
              className="flex min-h-9 items-baseline gap-2 rounded-sm px-3 py-2 text-sm leading-5 transition-colors duration-100 hover:bg-sunk/60 max-lg:min-h-11"
            >
              <span aria-hidden className="w-8 shrink-0 font-mono text-[0.8125rem] text-ink-3">
                {quadro.quadro}
              </span>
              <span className="min-w-0 flex-1 truncate text-ink-2">
                <span className="sr-only">Quadro {quadro.quadro}, </span>
                {quadro.title}
              </span>
              <QuadroState quadro={quadro} />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function QuadroState({ quadro }: { quadro: QuadroSummary }) {
  const { missing, doubt, read, toDo, caf } = quadro;
  if (missing === 0 && doubt === 0)
    return read > 0 ? (
      <span className="shrink-0 text-ink-3">{read} nel documento</span>
    ) : toDo === 0 && caf > 0 ? (
      <span className="shrink-0 text-ink-3">a cura del CAF</span>
    ) : (
      <span className="inline-flex shrink-0 items-center gap-1 text-ink-2">
        <Check className="size-3.5 self-center" aria-hidden />
        completo
      </span>
    );
  return (
    <span className="flex shrink-0 gap-2">
      {doubt > 0 && <span className="text-warn">{doubt} da controllare</span>}
      {missing > 0 && (
        <span className={cn(MISSING.operator.text)}>
          {missing} {missing === 1 ? "manca" : "mancano"}
        </span>
      )}
    </span>
  );
}
