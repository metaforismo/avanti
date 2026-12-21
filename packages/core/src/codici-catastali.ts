import { comuni, stati } from "./codici-catastali.data";

/**
 * Birth place of a cadastral code, from the ANPR tables (see docs/research/codice-fiscale.md).
 * Server only: about 330 KB of data, parsed on first use. Import this module lazily
 * (`await import("@avanti/core/codici-catastali")`) and never from client components.
 */
export type BirthPlace = {
  kind: "comune" | "estero";
  /** Name in use at the birth date (comune) or official ANPR name (state). */
  name: string;
  /** Province abbreviation at the birth date; null abroad or when ANPR has none. */
  province: string | null;
  /** The comune no longer exists (merged or suppressed). */
  ceased: boolean;
  /** Today's name, when the comune still exists under another name. */
  currentName: string | null;
};

type Period = { start: string; name: string; province: string };
let comuniIndex: Map<string, { periods: Period[]; ceased: boolean }> | undefined;
let statiIndex: Map<string, string> | undefined;

function indexes() {
  if (!comuniIndex || !statiIndex) {
    comuniIndex = new Map(
      comuni.split("\n").map((line) => {
        const [code, ...parts] = line.split(";");
        const ceased = parts.at(-1)?.startsWith("-") ?? false;
        const periods = (ceased ? parts.slice(0, -1) : parts).map((part, index) => {
          const fields = part.split(",");
          return index === 0
            ? { start: "", name: fields[0]!, province: fields[1]! }
            : { start: fields[0]!, name: fields[1]!, province: fields[2]! };
        });
        return [code!, { periods, ceased }];
      }),
    );
    statiIndex = new Map(
      stati.split("\n").map((line) => {
        const at = line.indexOf(",");
        return [line.slice(0, at), line.slice(at + 1)];
      }),
    );
  }
  return { comuniIndex, statiIndex };
}

/** `birthDate` is ISO; null when the code is not in the tables. */
export function lookupBirthPlace(code: string, birthDate: string): BirthPlace | null {
  const { comuniIndex, statiIndex } = indexes();
  const upper = code.toUpperCase();
  if (upper.startsWith("Z")) {
    const name = statiIndex.get(upper);
    return name ? { kind: "estero", name, province: null, ceased: false, currentName: null } : null;
  }
  const entry = comuniIndex.get(upper);
  if (!entry) return null;
  const day = birthDate.replaceAll("-", "");
  const period = entry.periods.findLast((candidate) => candidate.start <= day) ?? entry.periods[0]!;
  const latest = entry.periods.at(-1)!;
  return {
    kind: "comune",
    name: period.name,
    province: period.province || null,
    ceased: entry.ceased,
    currentName: !entry.ceased && latest.name !== period.name ? latest.name : null,
  };
}
