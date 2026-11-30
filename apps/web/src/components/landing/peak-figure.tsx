"use client";

import { useId, useState } from "react";

/** INPS, Osservatorio DSU e ISEE (febbraio 2026): the share of DSU filed from January to March. */
const FIRST_QUARTER_SHARE = 0.71;
const DEFAULT_YEARLY = 1200;
const MIN = 100;
const MAX = 5000;

const format = new Intl.NumberFormat("it-IT");

/**
 * The figure is the visitor's own: their yearly DSU, times the national share that arrives in
 * the first quarter. The server renders the default, so without JavaScript the figure is there
 * and true for that number.
 *
 * One announcement per step: the slider says both numbers in its value text, and nothing else
 * here is a live region (the <output> would be one by default).
 */
export function PeakFigure() {
  const [yearly, setYearly] = useState(DEFAULT_YEARLY);
  const id = useId();
  const peak = Math.round(yearly * FIRST_QUARTER_SHARE);

  return (
    <>
      <div data-ui className="mt-7 w-full max-w-[26rem] rounded-[10px] bg-on-stamp/10 p-4 pb-3">
        <label htmlFor={id} className="flex items-baseline justify-between gap-4 text-on-stamp">
          <span className="text-[0.9375rem]">DSU del vostro sportello in un anno</span>
          <span aria-hidden className="tabular text-xl font-semibold">
            {format.format(yearly)}
          </span>
        </label>
        <input
          id={id}
          type="range"
          min={MIN}
          max={MAX}
          step={50}
          value={yearly}
          aria-valuetext={`${format.format(yearly)} DSU l’anno, ${format.format(peak)} tra gennaio e marzo`}
          onChange={(event) => setYearly(Number(event.target.value))}
          className="peak-range mt-1 w-full"
        />
        <p aria-hidden className="tabular flex justify-between text-[0.8125rem] text-on-stamp">
          <span>{format.format(MIN)}</span>
          <span>{format.format(MAX)}</span>
        </p>
      </div>

      {/* The caption always under the figure: a figure that grows by a digit must not push it
          to another line while the visitor drags. */}
      <p data-reveal className="mt-auto pt-16 text-on-stamp">
        <span className="tabular block min-w-[4ch] font-display text-[clamp(7rem,19vw,20rem)] leading-[0.8] font-bold tracking-[-0.02em]">
          {format.format(peak)}
        </span>
        <span className="mt-3 block font-display text-[clamp(1.25rem,0.6rem+2.2vw,2.5rem)] leading-tight font-semibold">
          tra gennaio e marzo
        </span>
      </p>
    </>
  );
}
