import type { ChecklistStatus, ErrorCode, Language, MemberRole } from "@avanti/contracts";
import { plural, type PluralForms } from "@avanti/core/plural";
import type { DocumentCounts } from "@avanti/core/readiness";
import { hasRtl, isolate } from "./bidi";

/**
 * Interface strings for the citizen flow. Catalog content (questions, checklist items) comes
 * already localized from the API; these cover only the chrome around it.
 * Italian is the source; every other language must define every key (enforced by the type).
 * A message with a count is a `PluralForms` object, rendered with `plural(language, n, forms)`:
 * each language writes the forms its own plural rules need (messages.test.ts checks them).
 */
export const it = {
  common: {
    pageTitle: "La tua pratica",
    stalledTitle: "La pagina non ha finito di caricarsi.",
    stalledReload: "Ricarica",
    decrease: "Diminuisci",
    increase: "Aumenta",
    skipToContent: "Vai al contenuto",
    back: "Indietro",
    continue: "Continua",
    cancel: "Annulla",
    retry: "Riprova",
    close: "Chiudi",
    edit: "Modifica",
    remove: "Elimina",
    loading: "Caricamento…",
    optional: "facoltativo",
    yes: "Sì",
    no: "No",
    save: "Salva",
    language: "Lingua",
  },
  conversation: {
    charCount: "{n} caratteri su {max}",
    placeholder: "Scrivi qui, con parole tue",
    send: "Invia",
    reading: "Sto leggendo…",
    slow: "Ci vuole un po’ più del solito. Resta su questa pagina: non serve inviare di nuovo.",
    understoodTitle: "Ho capito così",
    understoodHint: "Diventa una risposta solo quando confermi.",
    confirmAll: "Sì, è giusto",
    accountTypes: { deposit: "conto o carta", investment: "investimenti", unknown: "altro" },
    confirmOne: "Conferma",
    fix: "Correggi",
    drop: "Non è giusto",
    because: "Hai scritto:",
    checkBelow: "Ecco cosa ho capito: controlla qui sotto.",
    speak: "Parla",
    stop: "Ferma",
    recording: "Registrazione in corso",
    transcribing: "Sto trascrivendo…",
    micDenied: "Non posso usare il microfono: controlla i permessi del browser.",
    voiceUnavailable: "La voce non è disponibile ora: scrivi pure.",
    voiceTooLong: "Al massimo un minuto: registra un pezzo alla volta.",
    you: "Tu",
    avanti: "Avanti",
    completeTitle: "Domande finite",
    completeBody: "Ora prepariamo i documenti.",
    toDocuments: "Vai ai documenti",
  },
  assistant: {
    open: "Aiuto",
    title: "Assistente",
    disclaimer:
      "Risponde in automatico sulla tua pratica. Per le decisioni c’è l’operatore del CAF.",
    placeholder: "Scrivi la tua domanda",
    empty: "Come posso aiutarti?",
    send: "Invia",
    thinking: "Sto scrivendo…",
    you: "Tu",
    assistant: "Assistente",
    suggestQuestion: "Cosa significa questa domanda?",
    suggestDocument: "Dove trovo questo documento?",
    suggestPhoto: "Come faccio una buona foto?",
    suggestNext: "Cosa succede dopo?",
    askDesk: "Chiedi allo sportello",
    askDeskShort: "Allo sportello",
    askDeskHint: "La legge un operatore del CAF: ti risponde qui o ti contatta.",
    askDeskSend: "Invia allo sportello",
    askDeskSent: "Domanda inviata allo sportello.",
    emergency: "Se tu o qualcuno siete in pericolo, chiama subito il 112.",
    goToDocuments: "Vai ai documenti",
    sources: "Fonti",
    remaining: {
      one: "Puoi fare ancora una domanda oggi.",
      other: "Puoi fare ancora {n} domande oggi.",
    },
    limit: "Oggi hai fatto molte domande. Riprova domani o chiedi allo sportello.",
    error: "L’assistente non risponde ora. Riprova tra poco.",
    askAboutQuestion: "Non è chiaro? Chiedi all’assistente",
    freeform: "Rispondi a parole tue",
    freeformHint: "Scrivi come lo diresti allo sportello.",
    freeformUnderstand: "Continua",
    freeformUnderstood: "Ho capito:",
    freeformConfirm: "Sì, è giusto",
    freeformRetry: "No, riscrivo",
  },
  start: {
    pageTitle: "Prepara la tua pratica",
    title: "Prepariamo insieme la tua pratica",
    lead: "Rispondi alle domande e carica i documenti dal telefono. Quando arrivi allo sportello è già tutto pronto.",
    chooseLanguage: "In che lingua preferisci?",
    privacy:
      "Le tue risposte e i tuoi documenti servono solo a preparare la pratica e vengono inviati a {org}.",
    privacyLink: "Leggi l’informativa",
    consent: "Ho letto l’informativa e voglio iniziare",
    consentRequired: "Per iniziare devi accettare l’informativa.",
    cta: "Inizia",
    resume: "Riprendi la pratica iniziata",
    resumeHint: "Hai già iniziato una pratica su questo telefono.",
    startNew: "Inizia una nuova pratica",
    officeNotFound: "Sportello non trovato",
    officeNotFoundHint:
      "Il link potrebbe essere incompleto: inquadra di nuovo il QR code o chiedi allo sportello un nuovo link.",
    noAccount: "Non serve registrarsi.",
    time: "Il tempo dipende dalla famiglia: puoi interrompere e riprendere quando vuoi.",
    aiNotice:
      "Ti guida un assistente automatico basato su intelligenza artificiale. Un operatore del CAF controlla tutto prima di fare la pratica.",
    keepHandy: "Cosa tenere a portata di mano",
    keepHandyItems: [
      "Documento d’identità",
      "Tessere sanitarie della famiglia",
      "CU o altri redditi",
      "Estratti conto o app della banca",
    ],
  },
  need: {
    title: "Cosa devi fare?",
    hint: "Scrivilo con parole tue, come lo diresti allo sportello. Puoi aggiungere dettagli sulla tua famiglia.",
    placeholder: "Per esempio: devo fare l’ISEE per l’asilo di mia figlia",
    examplesLabel: "Oppure tocca un esempio",
    examples: [
      "Devo fare l’ISEE",
      "Devo fare il 730",
      "Devo rinnovare il permesso di soggiorno",
      "Devo chiedere l’assegno unico",
    ],
    send: "Continua",
    pick: "Preferisco scegliere da un elenco",
    pickTitle: "Scegli la pratica",
    available: "Disponibile",
    beta: "In prova",
    comingSoon: "Presto disponibile",
    minutes: { one: "circa un minuto", other: "circa {n} minuti" },
    tooShort: "Scrivi qualche parola in più.",
  },
  interview: {
    inferred: "Dedotto da quello che hai scritto: controlla",
    progressLabel: "Domande: {n} di {total}",
    remainingOne: "Ultima domanda",
    remainingMany: "Ancora circa {n} domande",
    remainingOpen: "Ora: {section}",
    remainingSteps: "Solo le domande che servono, passo dopo passo",
    remainingAtLeast: { one: "Ancora almeno una domanda", other: "Ancora almeno {n} domande" },
    assistant: "Assistente automatico",
    known: "Abbiamo capito",
    why: "Perché te lo chiediamo",
    skip: "Salta",
    yourAnswers: "Le tue risposte",
    writeInstead: "Scrivi a parole tue",
    writePlaceholder: "Scrivi qui…",
    send: "Invia",
    selectAtLeastOne: "Scegli almeno una risposta.",
    required: "Questa risposta serve per continuare.",
    numberInvalid: "Scrivi un numero valido.",
    thinking: "Sto leggendo…",
    section: "Sezione",
  },
  members: {
    birthYearInvalid: "Scrivi un anno a 4 cifre, per esempio 1985.",
    birthYearPlaceholder: "es. 1985",
    removeUnnamed: "Rimuovi questa persona",
    title: "Persone",
    add: "Aggiungi una persona",
    firstName: "Nome",
    lastName: "Cognome",
    birthYear: "Anno di nascita",
    role: "Chi è per te",
    you: "Tu",
    confirm: "Conferma il nucleo",
    empty: "Aggiungi almeno te stesso.",
    roles: {
      richiedente: "Io",
      coniuge: "Coniuge o partner",
      figlio: "Figlio o figlia",
      genitore: "Genitore",
      altro: "Altra persona",
    } satisfies Record<MemberRole, string>,
  },
  docs: {
    duplicate: "Questo file c’era già: non l’abbiamo caricato una seconda volta.",
    resumeTitle: "Non hai tutto adesso?",
    resumeBody:
      "Puoi chiudere: quello che hai caricato resta salvato. Riapri questo link quando hai gli altri documenti.",
    photoTipsTitle: "Consigli per la foto",
    photoTip1: "Appoggia il documento su un tavolo scuro, ben illuminato.",
    photoTip2: "Inquadra tutti e quattro gli angoli, senza dita sopra.",
    photoTip3: "Niente flash e niente riflessi: il testo deve leggersi bene.",
    photoTip4: "Se il documento ha più pagine o il retro, fotografale tutte.",
    preview: "Anteprima",
    household: "Per tutto il nucleo familiare",
    title: "I documenti da preparare",
    lead: "Fotografa o carica ogni documento. Li controlliamo subito e ti diciamo se manca qualcosa.",
    progress: { one: "{done} di {total} pronto", other: "{done} di {total} pronti" },
    upload: "Carica",
    addPage: "Aggiungi pagina",
    takePhoto: "Scatta una foto",
    chooseFile: "Scegli un file",
    howToGet: "Dove lo trovo",
    optional: "Se ce l’hai",
    forMember: "di {name}",
    checking: "Sto controllando il documento…",
    uploading: "Caricamento in corso…",
    fromDesk: "Aggiunto dallo sportello",
    checkOk: "Letto: sembra a posto.",
    received: "Ricevuto: lo controlla l’operatore.",
    keep: "È giusto così",
    kept: "Hai confermato che è giusto così: lo controlla lo sportello.",
    keepHint: "Se il documento è giusto lo stesso, dillo: lo controlla l’operatore.",
    reused: {
      label: "Dall’anno scorso",
      valido: "ancora valido",
      da_aggiornare: "da aggiornare",
      da_verificare: "da controllare",
    },
    addAll: "Aggiungili tutti insieme",
    addAllHint:
      "Fotografa o scegli quello che hai davanti, in qualsiasi ordine. Per ognuno ti proponiamo dove va: confermi tu.",
    nextPhoto: "Fotografa il prossimo",
    chooseMany: "Scegli più file",
    leftHome: "{n} da cercare in casa",
    leftRequest: "{n} da chiedere",
    groupHome: "Di solito li hai in casa",
    groupRequest: "Da chiedere",
    groupRequestHint: "Li rilascia la banca, il datore di lavoro o un ufficio: chiedili per primi.",
    groupLater: "Se ce li hai",
    groupLaterHint: "Non bloccano la pratica: puoi anche portarli allo sportello.",
    sort: { one: "Un documento da sistemare", other: "{n} documenti da sistemare" },
    sortHint:
      "Non valgono finché non confermi dove vanno. Se non sai cos’è, lascialo qui: ci pensa lo sportello.",
    seemsRead: "Sembra questo:",
    seemsName: "Dal nome del file sembra:",
    seemsLast: "È l’ultimo che manca. È questo?",
    yesThis: "Sì, è questo",
    notThis: "No, è un altro",
    whatIsIt: "Che documento è?",
    whoseIsIt: "Di chi è?",
    chooseFromList: "Scegli dalla lista",
    stillMissing: "Mancano ancora",
    alreadyAdded: "Già caricati: aggiungi una pagina",
    several: "Qui dentro ci sono più documenti",
    severalHint: "Segna tutti quelli che vedi, poi conferma.",
    confirmPlaces: "Conferma",
    move: "Sposta",
    placed: "Messo in: {title}",
    lost: {
      one: "Un file non è arrivato: la pagina si è chiusa prima. Sceglilo di nuovo.",
      other: "{n} file non sono arrivati: la pagina si è chiusa prima. Sceglili di nuovo.",
    },
    retryAll: "Riprova tutti",
    removeConfirm: "Eliminare questo documento?",
    removed: "Documento eliminato",
    tooLarge:
      "Il file è troppo grande. Il massimo è 4 MB: prova a fotografare la pagina invece del PDF.",
    unsupported: "Questo tipo di file non è supportato. Usa una foto (JPG, PNG) o un PDF.",
    caseFull:
      "Hai raggiunto il limite di documenti per questa pratica: 60 file o 120 MB in tutto. Elimina quelli che non servono e riprova.",
    compressFailed: "Non riesco a ridurre questa foto. Prova a fotografare di nuovo.",
    allDone: "Tutti i documenti obbligatori sono pronti.",
    missing: {
      one: "Ne manca 1. Puoi inviare lo stesso: lo sportello te lo chiederà.",
      other: "Ne mancano {n}. Puoi inviare lo stesso: lo sportello te li chiederà.",
    },
    statusChecking: "In lettura",
    inCheck: { one: "{n} in lettura", other: "{n} in lettura" },
    allUploaded: {
      one: "Hai caricato tutto: sto ancora controllando un documento.",
      other: "Hai caricato tutto: sto ancora controllando {n} documenti.",
    },
    toReview: "Vai al riepilogo",
    groupOther: "Altri documenti",
    operatorNote: "Nota dello sportello",
    status: {
      missing: "Da caricare",
      uploaded: "Caricato",
      issue: "Da controllare",
      verified: "Verificato",
      rejected: "Da rifare",
      waived: "Non serve",
    } satisfies Record<ChecklistStatus, string>,
    pages: { one: "{n} pagina", other: "{n} pagine" },
  },
  review: {
    checkFields: "Controlla i campi segnati.",
    fieldInvalid: "Controlla questo dato.",
    showAll: "Mostra tutti ({n})",
    missingList: "Cosa manca",
    title: "Controlla e invia",
    lead: "Ultimo passo. Lo sportello riceve il fascicolo e ti contatta se serve altro.",
    practice: "Pratica",
    household: "Nucleo",
    documents: "Documenti",
    contact: "I tuoi contatti",
    contactHint: "Servono allo sportello per richiamarti. Almeno uno tra telefono ed email.",
    firstName: "Nome",
    lastName: "Cognome",
    phone: "Telefono",
    email: "Email",
    note: "Vuoi dire qualcosa allo sportello?",
    confirm: "Confermo che le informazioni sono vere e voglio inviarle a {org}.",
    submit: "Invia allo sportello",
    contactRequired: "Scrivi almeno un telefono o un’email.",
    fieldRequired: "Campo obbligatorio.",
    emailInvalid: "Controlla l’email.",
    confirmRequired: "Devi confermare per inviare.",
    renewalConsent: "Avvisami via email quando sarà il momento di rinnovare l’ISEE",
    renewalConsentHint: "Una volta l’anno, dal CAF. Puoi cambiare idea quando vuoi.",
    editAnswers: "Modifica risposte",
    editDocuments: "Modifica documenti",
    waitChecking: {
      one: "Sto ancora controllando un documento: potrai inviare tra poco.",
      other: "Sto ancora controllando {n} documenti: potrai inviare tra poco.",
    },
  },
  done: {
    share: "Condividi",
    copyFailed: "Copia non riuscita: tieni premuto sul link qui sotto per copiarlo.",
    title: "Fatto. La pratica è allo sportello.",
    lead: "Se serve altro ti scriviamo qui e ti contattiamo. Puoi riaprire questo link quando vuoi.",
    reference: "Codice pratica",
    bring: "Allo sportello porta un documento d’identità.",
    save: "Salva questo link: è il tuo accesso personale alla pratica.",
    copyLink: "Copia il link",
    copied: "Link copiato",
    ready: "La pratica è stata verificata dallo sportello.",
    inReview: "Un operatore sta controllando la pratica.",
    closed: "La pratica è chiusa.",
    book: "Prenota l’appuntamento",
    bookHint: "Si apre il sito di prenotazione dello sportello.",
    bringMissing: "Porta anche questi documenti allo sportello",
    bringMore: { one: "e un altro", other: "e altri {n}" },
    renewalSaved: "Scelta salvata",
    officeNote: "Indicazioni dello sportello",
  },
  request: {
    untranslated:
      "Lo sportello ha scritto in italiano: la traduzione automatica non era disponibile.",
    title: "Lo sportello ti chiede",
    lead: "Completa queste voci e la pratica torna allo sportello.",
    resend: "Ho completato, invia di nuovo",
  },
  privacy: {
    open: "I tuoi dati e la privacy",
    title: "I tuoi dati",
    lead: "Cosa conserviamo per questa pratica, per quanto tempo e cosa puoi fare tu.",
    whoTitle: "Chi li tratta",
    who: "{org} è il titolare del trattamento: decide come usare i tuoi dati per la pratica. Avanti è il servizio che usa per prepararla e li tratta per suo conto.",
    whatTitle: "Cosa conserviamo",
    what: "Le risposte, le persone del nucleo familiare, i recapiti, i messaggi e i documenti che carichi, con il controllo automatico di ciascuno.",
    documents: {
      "=0": "Non hai ancora caricato documenti.",
      one: "Hai caricato un documento.",
      other: "Hai caricato {n} documenti.",
    },
    ai: "Un assistente automatico legge messaggi e documenti per proporti risposte e controlli. Le decisioni sulla pratica le prende sempre una persona dello sportello. Avanti non usa i tuoi dati per addestrare l’intelligenza artificiale.",
    keepTitle: "Per quanto tempo",
    linkUntil: "Il link funziona fino al {date}.",
    retention: {
      one: "Quando il link scade o la pratica viene chiusa, i dati restano ancora un giorno, poi Avanti li cancella.",
      other:
        "Quando il link scade o la pratica viene chiusa, i dati restano ancora {n} giorni, poi Avanti li cancella.",
    },
    retentionGeneric: "Restano solo per il tempo stabilito da {org}, poi Avanti li cancella.",
    officeArchive:
      "Se lo sportello deve conservare la pratica per legge, lo fa nel proprio archivio.",
    copyTitle: "Scarica una copia",
    copy: "Un file ZIP con le risposte, i messaggi e i documenti che hai caricato.",
    copyAction: "Scarica la copia",
    deleteTitle: "Cancella la pratica",
    deleteSelf:
      "Non l’hai ancora inviata allo sportello: puoi cancellarla tu, con tutti i documenti e i messaggi.",
    deleteAction: "Cancella la pratica…",
    deleteConfirmTitle: "Cancellare la pratica?",
    deleteConfirm:
      "Risposte, documenti e messaggi vengono cancellati subito e questo link smette di funzionare. Non si può annullare: se ti serve, dovrai ricominciare da capo.",
    deleteConfirmAction: "Sì, cancella tutto",
    deletedTitle: "Pratica cancellata",
    deletedBody:
      "Abbiamo cancellato risposte, documenti e messaggi. Per un anno resta solo un registro tecnico delle operazioni, senza il loro contenuto. Nelle copie di sicurezza (backup) restano solo fino alla loro scadenza, senza essere usati.",
    deleteGone:
      "Questo link non è più valido. Se avevi già cancellato la pratica, è fatto; altrimenti chiedi allo sportello.",
    requestTitle: "Chiedi la cancellazione",
    request:
      "La pratica è già allo sportello: decide {org}, che di norma ti risponde entro un mese (il termine può allungarsi di due mesi, e in quel caso ti spiega perché). Alcuni dati possono restare se la legge obbliga a conservarli.",
    requestAction: "Chiedi la cancellazione…",
    requestConfirmTitle: "Chiedere la cancellazione?",
    requestConfirm:
      "Lo sportello riceve la richiesta e può contattarti per verificare chi sei. Se avevi chiesto gli inviti per il rinnovo, si fermano subito.",
    requestConfirmAction: "Invia la richiesta",
    requested:
      "Richiesta inviata il {date}. Lo sportello ti risponde di norma entro un mese, prorogabile di due mesi spiegandoti perché.",
    rightsTitle: "Gli altri diritti",
    rights:
      "Puoi chiedere a {org} di vedere o correggere i tuoi dati, di limitarne l’uso o di opporti. Se pensi che siano trattati male, puoi fare reclamo al Garante per la protezione dei dati personali.",
    fullNotice: "Informativa completa (in italiano)",
  },
  ticket: {
    open: "Il tuo biglietto, numero {number}",
    title: "Il tuo biglietto",
    code: "Il tuo codice",
    steps: "A che punto sei",
    done: "Fatto",
    now: "Adesso",
    todo: "Da fare",
    stamp: "Consegnata",
  },
  steps: {
    need: "Esigenza",
    interview: "Domande",
    documents: "Documenti",
    review: "Invio",
    submitted: "Inviata",
  },
  status: {
    progress: "Completato al {n}%",
    expires: "Il link scade il {date}",
    help: "Hai bisogno di aiuto?",
    call: "Chiama lo sportello",
    hours: "Orari",
  },
  errors: {
    gone: "Questo elemento non c’è più: forse è stato eliminato da un’altra scheda o da un altro telefono. Qui sotto trovi la pratica com’è ora.",
    expiredTitle: "Questo link è scaduto",
    expiredBody:
      "Per sicurezza i link durano un tempo limitato. Chiedi allo sportello di mandartene uno nuovo.",
    notFoundTitle: "Link non valido",
    notFoundBody:
      "Controlla di aver copiato tutto il link, oppure chiedi allo sportello di inviarlo di nuovo.",
    generic: "Qualcosa non ha funzionato. Riprova tra poco.",
    practiceUnavailable:
      "Questa pratica non si può ancora preparare con Avanti. Scegline un’altra o chiedi allo sportello.",
    network: "Connessione assente. Controlla la rete e riprova.",
    rateLimited: "Troppi tentativi in poco tempo. Aspetta un minuto e riprova.",
    changed:
      "La pratica è stata aggiornata nel frattempo, forse da un altro telefono o dallo sportello. Controlla la pagina e riprova.",
    offline:
      "Sei offline. Quello che hai già inviato è salvato: per continuare aspetta che torni la connessione.",
  },
};

export type CitizenMessages = typeof it;

type Widen<T> = T extends string
  ? string
  : T extends readonly string[]
    ? readonly string[]
    : T extends PluralForms
      ? PluralForms
      : { [K in keyof T]: Widen<T[K]> };

export type { Widen };
export { plural };

/**
 * «2 di 7 pronti · 1 in controllo»: with the documents still being read named, the counts here
 * and «Ne mancano …» above the button add up to the same total.
 */
export function documentsProgress(
  language: Language,
  counts: DocumentCounts,
  m: Widen<CitizenMessages>,
) {
  const ready = plural(language, counts.required, m.docs.progress, {
    done: counts.ready,
    total: counts.required,
  });
  return counts.checking
    ? `${ready} · ${plural(language, counts.checking, m.docs.inCheck)}`
    : ready;
}

/**
 * Replace `{name}` placeholders. Missing values are left visible so they get noticed. In a
 * right-to-left sentence each value is isolated: «CAF Demo Milano» or «8 gennaio 2027» must not
 * take the punctuation around it to the other side.
 */
export function format(template: string, values: Record<string, string | number>) {
  const rtl = hasRtl(template);
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in values ? (rtl ? isolate(String(values[key])) : String(values[key])) : match,
  );
}

export function errorMessage(m: Widen<CitizenMessages>, code: ErrorCode | "network" | "gone") {
  switch (code) {
    case "gone":
      return m.errors.gone;
    case "link_expired":
      return m.errors.expiredBody;
    case "not_found":
      return m.errors.notFoundBody;
    case "rate_limited":
      return m.errors.rateLimited;
    case "file_too_large":
      return m.docs.tooLarge;
    case "unsupported_file":
      return m.docs.unsupported;
    case "case_full":
      return m.docs.caseFull;
    case "network":
      return m.errors.network;
    case "practice_unavailable":
      return m.errors.practiceUnavailable;
    case "conflict":
      return m.errors.changed;
    default:
      return m.errors.generic;
  }
}

export const LANGUAGE_NAMES: Record<Language, { native: string; italian: string }> = {
  it: { native: "Italiano", italian: "Italiano" },
  en: { native: "English", italian: "Inglese" },
  fr: { native: "Français", italian: "Francese" },
  es: { native: "Español", italian: "Spagnolo" },
  ro: { native: "Română", italian: "Rumeno" },
  uk: { native: "Українська", italian: "Ucraino" },
  ar: { native: "العربية", italian: "Arabo" },
  bn: { native: "বাংলা", italian: "Bengalese" },
};
