"use client";

import type { UsualCase } from "@avanti/contracts";
import { PILOT_MISSING_GROUPS } from "@avanti/contracts/constants";
import { MISSING_GROUP_IT } from "@/lib/console/labels";
import { cn } from "@/lib/cn";

export type MissingGroup = UsualCase["missing"][number];

/**
 * What was missing, by kind of document. Fixed choices and no free text: there is nowhere to
 * write a name.
 */
export function MissingGroups({
  value,
  onChange,
  className,
}: {
  value: MissingGroup[];
  onChange: (value: MissingGroup[]) => void;
  className?: string;
}) {
  return (
    <fieldset className={className}>
      <legend className="text-sm text-ink-2">Che cosa mancava? Facoltativo.</legend>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {PILOT_MISSING_GROUPS.map((group) => {
          const on = value.includes(group);
          return (
            <button
              key={group}
              type="button"
              aria-pressed={on}
              onClick={() =>
                onChange(on ? value.filter((other) => other !== group) : [...value, group])
              }
              className={cn(
                "inline-flex min-h-11 items-center rounded-full border px-3.5 text-sm transition-colors duration-100 lg:min-h-8",
                "focus-visible:ring-2 focus-visible:ring-stamp focus-visible:outline-none",
                on
                  ? "border-ink bg-contrast font-semibold text-on-contrast"
                  : "border-line-strong text-ink-2 hover:border-ink-3 hover:text-ink",
              )}
            >
              {MISSING_GROUP_IT[group]}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
