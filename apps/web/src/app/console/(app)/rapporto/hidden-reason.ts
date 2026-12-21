import type { PilotReport } from "@avanti/contracts";

const list = (names: string[], max = 3) =>
  names.length <= max
    ? names.join(", ")
    : `${names.slice(0, max).join(", ")} e altre ${names.length - max}`;

/**
 * Which small groups hide the report's totals, in the reader's words. The report never says how
 * small (only «<5»), but it does show which cells are small: naming them tells the manager what
 * the dash depends on. Languages and kinds of practice under 5 never hide a total: the API pools
 * them into «altre». An office whose own figures are all publishable can be shown alone.
 */
export function hiddenBecause(report: Pick<PilotReport, "offices" | "total">) {
  // `short` fits under a figure; `long` names every group, in the note below the figures.
  const reasons: { short: string; long: string }[] = [];
  const offices = report.offices.length > 1 ? report.offices : [];
  const smallOffices = offices.filter((group) => group.starts === "<5" && group.office);
  if (smallOffices.length)
    reasons.push(
      smallOffices.length === 1
        ? {
            short: `${smallOffices[0]!.office!.name} ha meno di 5 pratiche`,
            long: `lo sportello ${smallOffices[0]!.office!.name} ha meno di 5 pratiche avviate`,
          }
        : {
            short: `${smallOffices.length} sportelli hanno meno di 5 pratiche`,
            long: `gli sportelli ${list(smallOffices.map((g) => g.office!.name))} hanno meno di 5 pratiche avviate`,
          },
    );
  const total = report.total;
  if (
    total.deliveries === "<5" ||
    total.integrations.requests === "<5" ||
    total.integrations.cases === "<5" ||
    total.completeness.complete === "<5" ||
    total.completeness.missing === "<5"
  )
    reasons.push({
      short: "un conteggio del periodo è sotto 5",
      long: "uno dei conteggi del periodo è sotto 5",
    });
  // Shown alone, an office keeps its figures only if nothing in it is small.
  const alone = offices.filter(
    (group) =>
      group.office &&
      typeof group.starts === "number" &&
      typeof group.deliveries === "number" &&
      // Thresholds carry the register's own samples, masked apart from the counts of the cases.
      !JSON.stringify({ ...group, thresholds: null }).includes('"<5"'),
  );
  return { reasons, alone: alone.map((group) => group.office!) };
}
