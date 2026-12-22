import type { DossierFact, Member, PracticeId } from "@avanti/contracts";
import { catalog, getPractice, practiceYear, type Answers } from "./catalog";

export function dossierSummary(
  practiceId: PracticeId | null,
  answers: Answers,
  household: Member[],
): { headline: string; facts: DossierFact[] } {
  const facts: DossierFact[] = [];
  if (!practiceId) return { headline: "Pratica da identificare", facts };
  const practice = getPractice(practiceId, "it", answers);
  if (household.length)
    facts.push({
      label: "Nucleo familiare",
      value: `${household.length} ${household.length === 1 ? "persona" : "persone"}`,
      source: "citizen",
    });
  if (practice.referenceYear)
    facts.push({
      label: "Anno dei dati",
      value: String(practice.referenceYear),
      source: "citizen",
    });
  if (typeof answers.housing === "string")
    facts.push({
      label: "Abitazione",
      value:
        (
          {
            rent: "In affitto",
            owned: "Di proprietà",
            hosted: "Ospite o altra situazione",
          } as Record<string, string>
        )[answers.housing] ?? "Da verificare",
      source: "citizen",
    });
  for (const [key, label] of [
    ["accounts_count", "Rapporti finanziari"],
    ["properties_count", "Immobili / terreni"],
    ["vehicles_count", "Veicoli / imbarcazioni"],
  ] as const) {
    if (typeof answers[key] === "number")
      facts.push({ label, value: String(answers[key]), source: "citizen" });
  }
  for (const [key, label] of [
    ["household_exceptions", "Nucleo familiare con persone non conviventi"],
    ["nonresident_parent", "Genitore non convivente del figlio minorenne"],
    ["applicant_parent_nonresident", "Genitore del richiedente non convivente (da chiarire)"],
    ["disability", "Disabilità"],
    ["university", "Prestazioni universitarie"],
    ["foreign_income", "Redditi esteri"],
    ["foreign_assets", "Beni esteri"],
    ["self_employed", "Lavoro autonomo"],
    ["maintenance", "Mantenimento"],
    ["exempt_income", "Redditi non presenti in CU o dichiarazione"],
    ["recent_income_drop", "Perdita di lavoro o calo di reddito recente (ISEE corrente)"],
  ] as const) {
    if (answers[key] === true)
      facts.push({ label, value: "Segnalato: verifica operatore necessaria", source: "citizen" });
  }
  return {
    headline: `${practice.name}${catalog[practiceId].declarationYear ? ` ${practiceYear(answers)}` : ""}`,
    facts,
  };
}

const timelineLabels: Record<string, string> = {
  "citizen.safety_notice": "Mostrato avviso di sicurezza: emergenza, contattare il 112",
  "renewals.listed": "Elenco rinnovi consultato",
  "renewal.created": "Rinnovo ISEE creato",
  "renewal.link_regenerated": "Link del rinnovo rigenerato",
  "renewal.invitation_queued": "Invito al rinnovo accodato",
  "renewal.household_confirmed": "Nucleo del rinnovo confermato dal cittadino",
  "renewal.consent_updated": "Preferenza per gli inviti al rinnovo aggiornata",
  "case.reused": "Nucleo e documenti riusati per una nuova pratica",
  "document.reuse_checked": "Validità del documento riusato controllata",
  "citizen.question": "Domanda del cittadino allo sportello",
  "document.kept": "Documento confermato dal cittadino: è giusto così",
  "citizen.reminder_sent": "Promemoria inviato",
  "citizen.reminder_simulated": "Invio promemoria simulato",
  "privacy.accepted": "Presa visione dell’informativa registrata",
  "citizen.data_exported": "Copia dei dati scaricata dal cittadino",
  "citizen.erasure_requested": "Il cittadino chiede la cancellazione dei suoi dati",
  "case.erasure_declined": "Richiesta di cancellazione chiusa senza cancellare",
  "case.link_created": "Link cittadino creato dall'operatore",
  "case.link_regenerated": "Link cittadino rigenerato dall'operatore",
  "answer.updated": "Risposte aggiornate dal cittadino",
  "answer.edited": "Risposta precedente modificata",
  "answer.desk_added": "Risposte raccolte allo sportello",
  "answer.corrected": "Risposta corretta allo sportello",
  "language.updated": "Lingua aggiornata",
  "review.started": "Revisione iniziata",
  "review.completed": "Revisione completata dall'operatore",
  "citizen.requested": "Integrazione richiesta al cittadino",
  "case.created": "Fascicolo aperto",
  "case.viewed": "Fascicolo consultato dall’operatore",
  "document.uploaded": "Documento caricato",
  "document.desk_uploaded": "Documento caricato dallo sportello",
  "document.analyzed": "Analisi documento completata",
  "document.reassigned": "Abbinamento documento modificato",
  "document.deleted": "Documento eliminato",
  "document.downloaded": "Documento consultato",
  "documents.archive_downloaded": "Documenti scaricati in un unico ZIP",
  "case.submitted": "Fascicolo inviato al CAF",
  "checklist.reviewed": "Voce della checklist revisionata",
  "case.requested": "Integrazione richiesta al cittadino",
  "case.in_review": "Fascicolo in revisione",
  "case.needs_citizen": "In attesa del cittadino",
  "case.reopened": "Fascicolo riaperto",
  "case.assigned": "Assegnazione aggiornata",
  "case.note_updated": "Nota interna aggiornata",
  "household.member_updated": "Dati di un componente completati dall’operatore",
  "checklist.verified": "Documento verificato",
  "checklist.rejected": "Nuovo documento richiesto",
  "checklist.waived": "Documento non necessario: motivo registrato",
  "checklist.reset": "Verifica annullata",
  "case.ready": "Fascicolo pronto per il gestionale",
  "case.closed": "Fascicolo chiuso",
  "case.exported": "Fascicolo esportato",
  "citizen.checklist_printed": "Elenco dei documenti stampato per il cittadino",
  "citizen.notice_whatsapp": "Avviso al cittadino preparato su WhatsApp",
  "citizen.notice_sms": "Avviso al cittadino preparato via SMS",
  "citizen.notice_copied": "Avviso al cittadino copiato",
  "dsu_sheet.viewed": "Prospetto DSU consultato",
};
/** Same events, said for what they are when the desk did them for the citizen. */
const deskLabels: Record<string, string> = {
  "case.submitted": "Fascicolo compilato allo sportello",
  "renewal.household_confirmed": "Nucleo del rinnovo confermato allo sportello",
};
export function timelineLabel(type: string, actor?: string): string {
  if (actor === "operator" && deskLabels[type]) return deskLabels[type];
  if (type === "copilot.asked") return "Domanda dell’operatore al fascicolo";
  if (type.startsWith("dsu_prefill.accepted:")) return "Valore DSU confermato dall’operatore";
  if (type.startsWith("dsu_prefill.rejected:")) return "Proposta DSU rifiutata dall’operatore";
  return timelineLabels[type] ?? "Attività registrata sul fascicolo";
}
