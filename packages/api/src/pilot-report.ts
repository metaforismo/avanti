import {
  PilotReport,
  PilotReportQuery,
  type PilotReportGroup,
  type PilotCount,
  type PilotThreshold,
  type Language,
  type PracticeId,
} from "@avanti/contracts";
import { romeMidnight, type MetricCase, type MetricEvent } from "./operator-metrics";
import {
  closedMonths,
  reportTimings,
  timingScope,
  timingThresholds,
  type PilotRegister,
} from "./pilot-timing-stats";

export type PilotCase = MetricCase & { officeId: string };
export type PilotOffice = { id: string; name: string };

export function pilotReportRange(query: PilotReportQuery) {
  const q = PilotReportQuery.parse(query);
  const next = new Date(`${q.to}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  // A leap-year calendar window can span 366 days plus an hour at the DST boundary.
  // The query schema bounds calendar dates; do not reapply an elapsed-hours limit.
  return { start: romeMidnight(q.from), end: romeMidnight(next.toISOString().slice(0, 10)) };
}
const small = (n: number) => n > 0 && n < 5;
const count = (n: number, suppress = false): PilotCount =>
  small(n) ? "<5" : n > 0 && suppress ? null : n;
const method = [
  "Avvio: una pratica creata nel periodo, anche se abbandonata o chiusa. Il rapporto include tutti i tipi di pratica; non isola la coorte ISEE ordinario del protocollo. Gli inviti mai aperti non sono registrati.",
  "Consegna: primo invio all'operatore entro la fine del periodo, fra le pratiche avviate nello stesso periodo. I reinvii non contano di nuovo. Non è una trasmissione agli enti. Le consegne di avvii precedenti sono escluse.",
  "Completezza alla consegna: quota di primi invii con zero segnalazioni bloccanti, salvata al primo invio. Non è la verifica umana al primo appuntamento. I valori mancanti sono esclusi dal denominatore e dichiarati.",
  "Integrazioni: eventi case.requested o citizen.requested dopo il primo invio, entro il periodo, e numero di pratiche consegnate interessate. Non contiamo il testo dei messaggi o contatti fuori Avanti.",
  "Minuti attivi: tempo di lavoro contato dal cronometro del fascicolo, o scritto a mano, per le pratiche chiuse e lavorate fino in fondo. Il cronometro somma gli intervalli fra due azioni nella pagina fino a 5 minuti, e fino a 15 minuti quando la scheda è nascosta (per esempio la copia nel gestionale); oltre si ferma e conta solo ciò che l'operatore aggiunge. Il lavoro fatto con il cronometro spento non è contato: un cronometro avviato tardi abbassa il tempo con Avanti.",
  "Percorso abituale: casi lavorati senza Avanti, registrati a mano uno per uno con pratica, minuti ed esito, senza dati del cittadino. Il confronto usa solo l'ISEE ordinario, in entrambi i percorsi e negli stessi mesi; le altre pratiche sono contate a parte.",
  "Mesi chiusi: il registro entra nel rapporto un mese intero alla volta, due settimane dopo la sua ultima settimana, e da quel giorno non cambia più. Una settimana appartiene al mese del suo lunedì. Una pratica riaperta dopo resta com'era.",
  "Pronte al primo appuntamento: risposta dell'operatore alla chiusura («aveva tutto?»), facoltativa. Chi non risponde resta fuori dal denominatore.",
  "Baseline: minuti manuali dichiarati nelle impostazioni attuali del CAF, comuni agli sportelli. È un dato dichiarato: non entra in nessuna differenza e in nessuna soglia.",
  "Soglie operative: 5 minuti netti risparmiati, +15 punti di completezza verificata, 70% consegne/avvii. Le prime due confrontano le mediane (tempo) e le quote (completezza) dei due percorsi del registro, con almeno 50 casi per percorso; il minimo viene dal protocollo e non garantisce significatività statistica. La media serve alla stima economica, non all'esito. Per la conversione servono 50 avvii e periodo concluso. Nessun arrotondamento prima della decisione.",
  "Lingue e tipi: distribuzione degli avvii secondo la lingua e il tipo attualmente salvati; tipo non classificato incluso. Non è lo storico dei cambi di lingua. Lingue e tipi con meno di 5 avvii in un gruppo sono accorpati in «altre» (null nella riga, uguale in ogni sportello e nel totale); se «altre» avrebbe meno di 5 avvii vi si aggiunge la voce visibile più piccola. Avvii meno righe visibili danno il conteggio di «altre», zero o almeno 5.",
  "Riservatezza: conteggi positivi inferiori a 5 sono <5. null indica dato non misurato, oscurato o accorpato in «altre»; i totali ricostruibili sono oscurati. Quote con numeratore o complemento piccolo e tempi con meno di 5 osservazioni sono oscurati. Zero resta zero. Il minimo di 50 è pubblico, non è un conteggio di cittadini. Per il registro l'unità è un mese di uno sportello: con almeno 5 casi entra nei numeri dello sportello e nel totale; con meno, solo nel totale insieme agli altri sportelli piccoli dello stesso mese, se arrivano a 5; altrimenti in nessun numero. Due rapporti confrontati differiscono quindi di unità intere, mai di un caso o di un giorno. Nessun dato è per operatore. Con almeno 50 risposte la quota di chi aveva tutto è pubblicata anche se un lato ha meno di 5 casi.",
  "Limiti: solo dati ancora conservati in Avanti alla generazione, osservati fino al minore fra fine periodo e ora di generazione; cancellazioni e retention riducono la coorte. Periodi futuri o incompleti non producono un esito di conversione. I periodi sono mesi interi. Fuori dal registro dei tempi, il confronto fra esportazioni può rivelare quante pratiche ha avuto un mese, anche se meno di 5; mai tempi o persone.",
];

function tally<K>(values: K[]) {
  const groups = new Map<K, number>();
  for (const key of values) groups.set(key, (groups.get(key) ?? 0) + 1);
  return groups;
}
/**
 * Keys pooled into «altre» before anything else is hidden, so a pilot with one language
 * of 1–4 cases keeps its totals. The set is the same in every office and in the total: a key
 * visible in one and hidden in another would be recovered by subtraction. A group whose «altre»
 * would itself be under 5 also gives up its smallest visible key, until no group is left small.
 */
export function pooledKeys<K>(groups: K[][]): Set<K> {
  const tallies = groups.map(tally);
  const hidden = new Set<K>();
  for (const counts of tallies) for (const [key, n] of counts) if (small(n)) hidden.add(key);
  for (let changed = true; changed;) {
    changed = false;
    for (const counts of tallies) {
      const rest = [...counts].reduce((sum, [key, n]) => sum + (hidden.has(key) ? n : 0), 0);
      if (!small(rest)) continue;
      const [next] = [...counts]
        .filter(([key]) => !hidden.has(key))
        .sort(([a, n], [b, m]) => n - m || String(a).localeCompare(String(b)));
      // Nothing left to add: the whole group is under 5 and its count is «<5» anyway.
      if (!next) continue;
      hidden.add(next[0]);
      changed = true;
    }
  }
  return hidden;
}
function partition<K extends string | null>(values: K[], hidden: Set<K>, suppress: boolean) {
  return [...tally(values)]
    .sort(([a], [b]) => String(a).localeCompare(String(b)))
    .map(([key, n]) => ({ key, count: hidden.has(key) ? null : count(n, suppress) }));
}
function group(
  office: PilotOffice | null,
  rows: PilotCase[],
  events: MetricEvent[],
  end: number,
  periodFinished: boolean,
  hidden: { languages: Set<Language>; practices: Set<PracticeId | null> },
  suppress = false,
): PilotReportGroup {
  const delivered = rows.filter((r) => r.submittedAt !== null && Date.parse(r.submittedAt) < end);
  const known = delivered.filter((r) => r.firstSubmissionComplete !== null);
  const complete = known.filter((r) => r.firstSubmissionComplete === true).length;
  // Every repeated sample can disclose a masked complement; suppress the group together.
  suppress ||=
    small(rows.length - delivered.length) ||
    small(delivered.length - known.length) ||
    small(known.length - complete);
  const deliveredById = new Map(delivered.map((r) => [r.id, r]));
  const requests = events.filter(
    (e) =>
      ["case.requested", "citizen.requested"].includes(e.type) &&
      e.caseId !== null &&
      deliveredById.has(e.caseId) &&
      Date.parse(e.at) >= Date.parse(deliveredById.get(e.caseId)!.submittedAt!) &&
      Date.parse(e.at) < end,
  );
  const requestedCases = new Set(requests.map((e) => e.caseId)).size;
  const ratio = (numerator: number, denominator: number) =>
    !suppress && denominator >= 5 && !small(numerator) && !small(denominator - numerator)
      ? numerator / denominator
      : null;
  const conversion = ratio(delivered.length, rows.length);
  const threshold = (
    id: PilotThreshold["id"],
    target: number,
    unit: PilotThreshold["unit"],
    reason: string,
  ): PilotThreshold => ({
    id,
    target,
    unit,
    minimumSample: 50,
    sample: 0,
    baselineSample: null,
    observed: null,
    outcome: "dati_insufficienti",
    reason,
  });
  const conversionThreshold = threshold(
    "delivery_rate",
    0.7,
    "ratio",
    "Servono almeno 50 avvii, un periodo concluso e celle pubblicabili.",
  );
  conversionThreshold.sample = count(rows.length, suppress);
  if (rows.length >= 50 && periodFinished && conversion !== null) {
    conversionThreshold.observed = conversion;
    conversionThreshold.outcome =
      delivered.length * 10 >= rows.length * 7 ? "raggiunta" : "non_raggiunta";
    conversionThreshold.reason =
      "Consegne della stessa coorte / avvii; confronto esatto con 70%. Risultato operativo, non prova causale.";
  }
  return {
    office,
    starts: count(rows.length, suppress),
    deliveries: count(delivered.length, suppress || small(rows.length - delivered.length)),
    deliveryRate: {
      label: "Primi invii della coorte / avvii",
      value: conversion,
      sample: count(rows.length, suppress),
    },
    completeness: {
      label:
        "Primi invii senza segnalazioni bloccanti / primi invii con valore registrato (proxy automatico)",
      value: small(delivered.length - known.length) ? null : ratio(complete, known.length),
      sample: count(known.length, suppress || small(delivered.length - known.length)),
      complete: count(complete, suppress || small(known.length - complete)),
      missing: count(delivered.length - known.length, suppress),
    },
    integrations: {
      requests: count(requests.length, suppress || small(requestedCases)),
      cases: count(requestedCases, suppress),
    },
    byLanguage: partition(
      rows.map((r) => r.language),
      hidden.languages,
      suppress,
    ).map(({ key, count: n }) => ({ language: key, count: n })),
    byPractice: partition(
      rows.map((r) => r.practiceId),
      hidden.practices,
      suppress,
    ).map(({ key, count: n }) => ({ practiceId: key, count: n })),
    thresholds: [conversionThreshold],
  };
}

export function calculatePilotReport(
  query: PilotReportQuery,
  rows: PilotCase[],
  events: MetricEvent[],
  offices: PilotOffice[],
  baselineMinutesPerCase: number | null,
  now: Date,
  register: PilotRegister = {
    enabled: false,
    rows: [],
    ...closedMonths(query.from, query.to, now),
  },
): PilotReport {
  const q = PilotReportQuery.parse(query);
  const { start, end } = pilotReportRange(q);
  const observedEnd = Math.min(end.getTime(), now.getTime());
  const ids = new Set(offices.map((o) => o.id));
  const cohort = rows.filter(
    (r) =>
      ids.has(r.officeId) &&
      (!q.office || r.officeId === q.office) &&
      Date.parse(r.createdAt) >= start.getTime() &&
      Date.parse(r.createdAt) < observedEnd,
  );
  const relevant = new Set(cohort.map((r) => r.id));
  const cohortEvents = events.filter(
    (e) =>
      e.caseId &&
      relevant.has(e.caseId) &&
      Date.parse(e.at) >= start.getTime() &&
      Date.parse(e.at) < observedEnd,
  );
  const officeByCase = new Map(cohort.map((r) => [r.id, r.officeId]));
  const rowsByOffice = new Map<string, PilotCase[]>();
  const eventsByOffice = new Map<string, MetricEvent[]>();
  for (const row of cohort) {
    const bucket = rowsByOffice.get(row.officeId) ?? [];
    bucket.push(row);
    rowsByOffice.set(row.officeId, bucket);
  }
  for (const event of cohortEvents) {
    const officeId = officeByCase.get(event.caseId!)!;
    const bucket = eventsByOffice.get(officeId) ?? [];
    bucket.push(event);
    eventsByOffice.set(officeId, bucket);
  }
  const selected = offices.filter((o) => !q.office || o.id === q.office);
  const officeRows = selected.map((o) => rowsByOffice.get(o.id) ?? []);
  const hidden = {
    languages: pooledKeys([cohort, ...officeRows].map((rows) => rows.map((r) => r.language))),
    practices: pooledKeys([cohort, ...officeRows].map((rows) => rows.map((r) => r.practiceId))),
  };
  const groups = selected.map((o, i) =>
    group(o, officeRows[i]!, eventsByOffice.get(o.id) ?? [], observedEnd, now >= end, hidden),
  );
  // A total and other offices must not reveal a suppressed office by subtraction (including
  // weighted means). Pooled languages and types are safe: the set is shared by every group.
  //
  // DA DECIDERE (fondatore, P7): il CAF è titolare dei dati. Oggi il rapporto a schermo, letto
  // solo dagli amministratori, sopprime come quello da condividere. In alternativa la
  // soppressione potrebbe valere solo per l'export PDF/CSV, con i conteggi esatti a schermo:
  // servirebbe una seconda forma del contratto (`PilotCount` rifiuta 1–4), quindi non è qui.
  const sensitive = groups.some(
    (g) =>
      JSON.stringify(g).includes('"<5"') || g.deliveries === null || g.completeness.sample === null,
  );
  const officeIds = selected.map((o) => o.id);
  const withTimings = (g: PilotReportGroup, officeId: string | null): PilotReportGroup => ({
    ...g,
    thresholds: [
      ...timingThresholds(timingScope(register.rows, officeId), register.enabled),
      ...g.thresholds,
    ],
  });
  return PilotReport.parse({
    version: 1,
    generatedAt: now.toISOString(),
    period: {
      from: q.from,
      to: q.to,
      timeZone: "Europe/Rome",
      startInclusive: start.toISOString(),
      endExclusive: end.toISOString(),
      observedUntilExclusive: new Date(observedEnd).toISOString(),
    },
    baseline: {
      manualMinutesPerCase: baselineMinutesPerCase,
      sample: null,
      completeAtFirstAppointment: null,
      label:
        "Baseline manuale dichiarata dal CAF nelle impostazioni attuali; campione e periodo non registrati",
    },
    method,
    timings: reportTimings(register, officeIds, q.office ?? null),
    // The register holds back its own small groups (see `release`): it is added after
    // `sensitive`, so a small register does not hide the counts of the cases.
    total: withTimings(
      group(null, cohort, cohortEvents, observedEnd, now >= end, hidden, sensitive),
      q.office ?? null,
    ),
    offices: groups.map((g) => withTimings(g, g.office!.id)),
  });
}
