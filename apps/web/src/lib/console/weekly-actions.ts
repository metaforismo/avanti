import type { CaseListResponse, Metrics, PilotTimingsOverview } from "@avanti/contracts";

export type WeeklyAction = {
  key: "erasure" | "overdue" | "ready" | "citizen" | "register" | "usual" | "untimed";
  title: string;
  body: string;
  href: string;
  /** Why this comes before the rest, when a term is running or someone has waited too long. */
  tag: string | null;
};
export type WeekInput = {
  queue: Pick<CaseListResponse, "counts" | "waitingOverdue" | "erasureRequests">;
  /** Null while its counts are not known. */
  register: Pick<PilotTimingsOverview, "avanti" | "abituale" | "minimumSample"> | null;
  registerOn: boolean;
  admin: boolean;
  office: string;
};

const many = (n: number, one: string, other: string) => `${n} ${n === 1 ? one : other}`;

/**
 * What to do this week, most pressing first: people whose request has a legal term, people who
 * have waited too long, work finished but not archived, then what the pilot still lacks. Only
 * things that can be done now, each with the page where to do them.
 */
export function weeklyActions({
  queue,
  register,
  registerOn,
  admin,
  office,
}: WeekInput): WeeklyAction[] {
  const actions: WeeklyAction[] = [];
  const list = (params: Record<string, string>) => {
    const search = new URLSearchParams(params);
    if (office) search.set("sportello", office);
    return `/console?${search}`;
  };
  const count = (status: keyof typeof queue.counts) => queue.counts[status] ?? 0;
  if (queue.erasureRequests > 0)
    actions.push({
      key: "erasure",
      title: `Rispondi a ${many(queue.erasureRequests, "richiesta di cancellazione", "richieste di cancellazione")}`,
      body: "La risposta è dovuta entro un mese dalla richiesta.",
      // The whole CAF's, whatever the office: so is the count.
      href: "/console?cancellazioni=1",
      tag: "Termine di legge",
    });
  if (queue.waitingOverdue > 0)
    actions.push({
      key: "overdue",
      title: `Prendi ${many(queue.waitingOverdue, "pratica che aspetta", "pratiche che aspettano")} da troppo`,
      body: "In coda da più di 2 giorni lavorativi, senza assegnatario.",
      href: list({ stato: "submitted", assegnatario: "none", ordina: "attesa" }),
      tag: "Attesa lunga",
    });
  if (count("ready") > 0)
    actions.push({
      key: "ready",
      title: `Chiudi ${many(count("ready"), "pratica pronta", "pratiche pronte")}`,
      body: "Già verificate: si copiano nel gestionale e si archiviano.",
      href: list({ stato: "ready" }),
      tag: null,
    });
  if (count("needs_citizen") > 0)
    actions.push({
      key: "citizen",
      title: `Senti ${count("needs_citizen") === 1 ? "il cittadino che deve" : `i ${count("needs_citizen")} cittadini che devono`} ancora rispondere`,
      body: "Hanno ricevuto una richiesta di integrazione.".replace(
        "Hanno",
        count("needs_citizen") === 1 ? "Ha" : "Hanno",
      ),
      href: list({ stato: "needs_citizen" }),
      tag: null,
    });
  if (!registerOn && admin)
    actions.push({
      key: "register",
      title: "Decidi se accendere il registro dei tempi",
      body: "Finché è spento, due soglie del pilota su tre restano senza dati.",
      href: "/console/tempi",
      tag: null,
    });
  if (!registerOn || !register) return actions;
  const { minimumSample } = register;
  if (register.abituale.timed < minimumSample)
    actions.push({
      key: "usual",
      title: "Registra i casi del percorso abituale",
      body: `${register.abituale.timed} su ${minimumSample}: senza, non c’è un confronto.`,
      href: "/console/tempi",
      tag: null,
    });
  if (register.avanti.untimed > 0 && register.avanti.timed < minimumSample)
    actions.push({
      key: "untimed",
      title: "Avvia il cronometro nei fascicoli",
      body: `${many(register.avanti.untimed, "pratica chiusa", "pratiche chiuse")} senza tempo, ${register.avanti.timed} con il tempo su ${minimumSample}.`,
      href: list({ stato: "in_review" }),
      tag: null,
    });
  return actions;
}

/** The answer above the numbers: is the desk keeping up? Only what the counts say. */
export function weekAnswer(
  week: Pick<Metrics, "casesSubmitted" | "casesReady">,
  waitingOverdue: number,
): string {
  if (waitingOverdue > 0)
    return `${many(waitingOverdue, "pratica aspetta", "pratiche aspettano")} da più di 2 giorni lavorativi.`;
  if (week.casesSubmitted === 0) return "Nessuna pratica arrivata negli ultimi 7 giorni.";
  if (week.casesReady >= week.casesSubmitted)
    return "Lo sportello tiene il passo: nessuno aspetta da troppo.";
  return "Nessuno aspetta da troppo, ma arrivano più pratiche di quante ne escono pronte.";
}

/** «+3 rispetto ai 7 giorni prima», without a sign of good or bad: more cases is neither. */
export function change(current: number, before: number): string {
  if (current === before) return "come nei 7 giorni prima";
  return `${current > before ? "+" : "−"}${Math.abs(current - before)} sui 7 giorni prima`;
}
