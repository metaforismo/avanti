import type { PilotCount, PilotReport, PilotReportGroup } from "@avanti/contracts";
import { csvCell } from "./audit-log";

const display = (value: string | number | null) =>
  value === null ? "Non misurato / oscurato" : String(value);
const counted = (value: PilotCount, one: string, other: string) =>
  value === null ? display(null) : `${value} ${value === 1 ? one : other}`;
const percentage = (value: number | null) =>
  value === null ? display(null) : `${(value * 100).toFixed(2)}%`;

/**
 * Languages and types pooled into «altre» are published as null; their sum is the starts minus
 * the visible rows, which the report guarantees to be zero or at least 5.
 */
export function pooledRest<C extends { count: PilotCount }>(starts: PilotCount, cells: C[]) {
  const pooled = cells.filter((cell) => cell.count === null);
  if (!pooled.length || typeof starts !== "number") return null;
  const shown = cells.reduce((sum, c) => sum + (typeof c.count === "number" ? c.count : 0), 0);
  return { cells: pooled, count: starts - shown };
}
const distribution = <C extends { count: PilotCount }>(
  starts: PilotCount,
  cells: C[],
  name: (cell: C) => string,
) => {
  const rest = pooledRest(starts, cells);
  const shown = (rest ? cells.filter((c) => c.count !== null) : cells).map(
    (c) => `${name(c)}: ${display(c.count)}`,
  );
  if (rest) shown.push(`altre (${rest.cells.map(name).join(", ")}): ${rest.count}`);
  return shown.join("; ") || "Nessun avvio";
};

/** A long-form sheet retains every field of the JSON, including method, samples and reasons. */
export function pilotReportCsv(report: PilotReport): string {
  const rows: string[][] = [["Sezione", "Sportello", "Campo", "Valore"]];
  function flatten(section: string, office: string, path: string, value: unknown): void {
    if (Array.isArray(value)) {
      value.forEach((v, i) => flatten(section, office, `${path}[${i}]`, v));
    } else if (typeof value === "object" && value !== null) {
      for (const [key, v] of Object.entries(value))
        flatten(section, office, path ? `${path}.${key}` : key, v);
    } else rows.push([section, office, path, value === null ? display(null) : String(value)]);
  }
  const pooled = (section: string, office: string, group: PilotReportGroup) => {
    const languages = pooledRest(group.starts, group.byLanguage);
    if (languages)
      rows.push([
        section,
        office,
        "byLanguage.altre",
        `${languages.count} (${languages.cells.map((c) => c.language).join(", ")})`,
      ]);
    const practices = pooledRest(group.starts, group.byPractice);
    if (practices)
      rows.push([
        section,
        office,
        "byPractice.altre",
        `${practices.count} (${practices.cells.map((c) => c.practiceId ?? "non classificata").join(", ")})`,
      ]);
  };
  const { total, offices, ...metadata } = report;
  flatten("Metodo e periodo", "", "", metadata);
  flatten("Totale", "", "", total);
  pooled("Totale", "", total);
  for (const group of offices) {
    flatten("Sportello", group.office!.name, "", group);
    pooled("Sportello", group.office!.name, group);
  }
  return "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export async function pilotReportPdf(report: PilotReport): Promise<Uint8Array> {
  const [{ PDFDocument }, { loadFonts, UnicodePrinter }] = await Promise.all([
    import("pdf-lib"),
    import("./export"),
  ]);
  const pdf = await PDFDocument.create();
  pdf.setTitle("Avanti - Rapporto del pilota");
  pdf.setAuthor("Avanti");
  pdf.setProducer("Avanti / pdf-lib");
  pdf.setCreationDate(new Date(report.generatedAt));
  pdf.setModificationDate(new Date(report.generatedAt));
  const printer = new UnicodePrinter(pdf, await loadFonts(pdf, JSON.stringify(report)), {
    header: "Avanti - Rapporto del pilota",
    subtitle: `${report.period.from} / ${report.period.to} - Europe/Rome`,
    footer: "Rapporto aggregato - risultati operativi, non prova causale",
  });
  printer.paragraph("Rapporto del pilota", 19);
  printer.paragraph(
    `Generato: ${report.generatedAt}. Osservato fino a: ${report.period.observedUntilExclusive}.`,
    9,
  );
  printer.paragraph(
    `${report.baseline.label}: ${counted(report.baseline.manualMinutesPerCase, "minuto", "minuti")} per caso.`,
    10,
  );
  const printGroup = (group: PilotReportGroup) => {
    printer.section(
      group.office ? `Sportello: ${group.office.name}` : "Totale degli sportelli selezionati",
    );
    printer.paragraph(
      `Avvii: ${display(group.starts)}; consegne: ${display(group.deliveries)}; consegne/avvii: ${percentage(group.deliveryRate.value)} (campione: ${display(group.deliveryRate.sample)}).`,
    );
    printer.paragraph(
      `Completezza alla consegna: ${percentage(group.completeness.value)}; senza blocchi: ${display(group.completeness.complete)}; campione: ${display(group.completeness.sample)}; valori mancanti: ${display(group.completeness.missing)}. Proxy automatico, da verificare.`,
    );
    printer.paragraph(
      `Integrazioni: ${counted(group.integrations.requests, "richiesta", "richieste")} su ${counted(group.integrations.cases, "pratica", "pratiche")}.`,
    );
    for (const time of group.times)
      printer.paragraph(
        `${time.label}: ${time.value === null ? display(null) : time.value.toFixed(2)} minuti; campione: ${display(time.sample)}.`,
      );
    printer.paragraph(
      `Lingue degli avvii: ${distribution(group.starts, group.byLanguage, (v) => v.language)}.`,
    );
    printer.paragraph(
      `Tipi di pratica: ${distribution(group.starts, group.byPractice, (v) => v.practiceId ?? "non classificata")}.`,
    );
    const titles = {
      net_minutes_saved: "Risparmio netto >=5 minuti",
      completeness_gain_pp: "Completezza verificata +15 punti",
      delivery_rate: "Consegne/avvii >=70%",
    };
    for (const threshold of group.thresholds) {
      printer.paragraph(
        `${titles[threshold.id]}: ${threshold.outcome.replaceAll("_", " ")}. Minimo: ${threshold.minimumSample}; campione: ${display(threshold.sample)}; campione baseline: ${display(threshold.baselineSample)}; valore: ${display(threshold.observed)}. ${threshold.reason}`,
        9,
      );
    }
  };
  printGroup(report.total);
  for (const group of report.offices) {
    printer.newPage();
    printGroup(group);
  }
  printer.newPage();
  printer.section("Come leggere il rapporto");
  for (const text of report.method) printer.paragraph(text, 9);
  printer.finish();
  return pdf.save();
}
