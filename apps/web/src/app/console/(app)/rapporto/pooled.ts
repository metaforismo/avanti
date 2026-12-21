import type { PilotCount } from "@avanti/contracts";

/**
 * Languages and kinds of practice under 5 come from the report as null rows, pooled into one
 * «altre» group. Its size is what the API lets anyone read: the starts minus the visible rows,
 * zero or at least 5 by construction. When the starts are hidden too, nothing is pooled here and
 * every row keeps its own dash.
 */
export function pooled<C extends { count: PilotCount }>(starts: PilotCount, cells: C[]) {
  const hidden = cells.filter((cell) => cell.count === null);
  if (!hidden.length || typeof starts !== "number") return { shown: cells, rest: null };
  const shown = cells.filter((cell) => cell.count !== null);
  const visible = shown.reduce((sum, c) => sum + (typeof c.count === "number" ? c.count : 0), 0);
  return { shown, rest: { cells: hidden, count: starts - visible } };
}
