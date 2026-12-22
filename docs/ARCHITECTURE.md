# Architettura

Avanti è un monorepo pnpm + Turborepo. Un solo deploy (Next.js su Vercel o Node), backend
montato dentro l'app web come handler Hono: niente CORS, niente secondo servizio da gestire.

```
cittadino ──► /pratica/[token]  ─┐
                                 │   apps/web (Next.js 16, App Router)
operatore ──► /console/*        ─┤        │
                                 │        ▼  app/api/[[...route]]/route.ts
landing   ──► /                 ─┘   packages/api   (Hono: routing, auth, servizi)
                                          │
                     ┌────────────────────┼──────────────────────┐
                     ▼                    ▼                      ▼
              packages/core        packages/db             servizi esterni
        (catalogo pratiche,     (Drizzle: PGlite in      (AI Gateway via AI SDK,
         intervista, checklist,  locale/test, Postgres    storage file: disco
         valutazione fascicolo)  in produzione)           locale / Vercel Blob)

packages/contracts — schemi zod condivisi tra frontend e backend (unica fonte di verità delle API).
```

Le pagine server possono chiamare l'API in-process (`app.request(...)`, solo GET pubbliche): lo
fa `/s/[office]` per mostrare CAF e sportello al primo paint. Next.js valuta `@avanti/api` una
volta per bundle e di nuovo a ogni hot reload, quindi il database è un singleton di processo
(`processSingleton` in `packages/api/src/runtime.ts`): PGlite ammette una sola istanza aperta
per cartella e due aperture concorrenti corrompono `.data/pglite`.

Lo stesso getter globale condivide anche un solo pool postgres-js (`max: 5` di default,
configurabile con `DATABASE_POOL_MAX`) e
serializza gli avvii concorrenti. Un fallimento dell’inizializzazione permette un nuovo
tentativo; un errore di richiesta non riapre il DB. `closeRuntimeDatabase()` è una
chiusura esplicita, idempotente e definitiva del runtime: attende un avvio pendente,
blocca nuovi ingressi API, attende richieste e lavori background registrati, chiude una volta e impedisce riaperture. Usarla nel teardown dei test che importano
il runtime condiviso o nell’host Node dopo aver fermato e drenato le richieste.
I test con `createApp`/`createDatabase({memory:true})` continuano a chiudere la loro
risorsa isolata. Next possiede SIGTERM/SIGINT: il pacchetto non installa listener che
interferiscano con il suo shutdown. Un host Node dedicato deve chiamare la chiusura
nel proprio handler dei segnali, dopo il drain. SIGKILL non consente cleanup.
La condivisione vale solo nello stesso processo/isolate: più processi non devono
aprire la stessa cartella PGlite; usare Postgres per un deployment con più worker.

## Pacchetti

| Pacchetto           | Responsabilità                                                                 | Owner     |
| ------------------- | ------------------------------------------------------------------------------ | --------- |
| `@avanti/contracts` | DTO e schemi zod delle API. Nessuna logica.                                    | condiviso |
| `@avanti/core`      | Dominio puro, senza I/O: catalogo, motore intervista, checklist, verifiche.    | backend   |
| `@avanti/db`        | Schema Drizzle, migrazioni, client, seed demo.                                 | backend   |
| `@avanti/api`       | App Hono: route, sessioni operatore, token cittadino, AI, storage, rate limit. | backend   |
| `@avanti/web`       | Landing, flusso cittadino, console operatore, design system.                   | frontend  |

## Principi

- **L'AI prepara, l'operatore decide.** Nessuna pratica viene trasmessa a enti: Avanti produce
  un fascicolo strutturato per l'operatore abilitato del CAF/patronato.
- **Deterministico prima, AI dopo.** Il catalogo delle pratiche (domande, regole, documenti) è
  codice versionato e testato. L'AI serve a capire il linguaggio naturale, classificare e
  controllare documenti. Senza chiave AI tutto funziona con euristiche (degradazione esplicita).
- **Il cittadino non crea account.** Accede con un link-capability (token casuale, 256 bit,
  salvato solo come hash) generato dal CAF o dal QR dello sportello. Il link scade.
- **Dati sensibili.** Documenti d'identità e redditi: minimizzazione, retention configurabile,
  audit log degli accessi, nessun dato personale nei log applicativi o negli URL (tranne il token).
- **Multilingua.** Il cittadino usa la propria lingua; l'operatore vede sempre l'italiano.

## Flussi principali

1. **Intake** — il cittadino apre il link dello sportello, sceglie la lingua, accetta l'informativa,
   descrive l'esigenza a parole sue. Il motore classifica la pratica (AI o parole chiave) e
   avvia l'intervista, saltando le domande a cui ha già risposto nel testo libero.
2. **Checklist** — dalle risposte il core genera la checklist personalizzata (per persona del
   nucleo, per conto corrente, per immobile, …).
3. **Documenti** — upload con stato `processing` persistito e analisi dopo la risposta (`after()`), con lease DB e recupero su lettura autorizzata/cron dei lavori interrotti; analisi (tipo, intestatario, anno, scadenza, leggibilità, pagine),
   segnalazioni in linguaggio semplice. Un file caricato su una voce resta su quella; uno aggiunto
   «tutti insieme» resta senza voce finché il cittadino non conferma la proposta (`placeDocument` in
   `@avanti/core/papers`: lettura AI, nome del file o ultima voce che manca).
4. **Invio** — il cittadino conferma; il fascicolo passa in coda all'operatore con riepilogo,
   problemi bloccanti e avvisi.
5. **Revisione** — l'operatore verifica/rifiuta voci, chiede integrazioni (tradotte nella lingua
   del cittadino), esporta il fascicolo (PDF/JSON) per il gestionale esistente.
6. **Andamento** — cosa fare questa settimana, se il pilota regge le tre soglie, e il registro dei
   tempi da cui viene la prova (spento finché il CAF non lo accende).

Vedi [API.md](API.md) per gli endpoint e [DATA_MODEL.md](DATA_MODEL.md) per lo schema.

## Estrazione euristica del racconto

`packages/core/src/extraction.ts` classifica la pratica ed estrae indizi dal testo,
senza I/O né chiavi AI. L’API la usa come fallback locale e come rete di sicurezza
per l’estrazione AI. Le lingue coperte sono italiano (`it`), inglese (`en`), francese
(`fr`), spagnolo (`es`), rumeno (`ro`), ucraino (`uk`), arabo (`ar`) e bengalese (`bn`).
La classificazione resta basata sulle parole chiave del catalogo; i lessici dei fatti
seguono la lingua scelta dal cittadino.

«ISEE per l’assegno unico» (e lo stesso con le parole di scopo delle otto lingue,
`ISEE_PURPOSE_PATTERNS`) è l’ISEE ordinario: la prestazione è lo scopo, non una seconda
pratica. Due richieste coordinate («ISEE e assegno unico») restano una scelta; dopo il tocco
sul pulsante l’API rilegge il racconto per la pratica scelta e lo propone da confermare.
Le proposte si validano nell’ordine del catalogo, ciascuna sulle risposte proiettate dalle
precedenti: il numero dei conti apre banca e tipo di ciascuno, che quindi non si richiedono.
Confermato il numero di persone, i ruoli raccontati entrano in `household_roles` e l’elenco
del nucleo parte con quei ruoli.

Il testo viene normalizzato in NFC, senza distinzione fra maiuscole e minuscole;
si tollerano accenti latini omessi, apostrofi tipografici, vocalizzazione araba e cifre
arabe/bengalesi. I segni bengalesi restano intatti. Le clausole si separano su
punteggiatura (anche `،` e `।`), congiunzioni e inizi di frasi riconosciuti. In arabo
si separa anche la `و` attaccata ai termini noti. La negazione vale nella propria
clausola, anche quando segue il parente, come in bengalese e ucraino.

Solo la convivenza dichiarata produce ruoli: citare un parente che lavora non lo
aggiunge al nucleo. Una lista di parenti può proseguire dopo virgole o congiunzioni,
anche con articoli, possessivi plurali e la preposizione ripetuta («și cei doi copii»,
«e con i nostri due figli», «and our two kids»); in arabo il numero può seguire il nome
(«أطفالي الثلاثة», solo numeri scritti con l'articolo: una cifra dopo il nome è un'età).
Il partner convivente (compagno/a, convivente, partner, …) entra nel nucleo come «altro»;
lo stesso figlio nominato due volte conta una volta. Un genitore negato resta fuori. Il genitore non convivente del richiedente produce
`applicant_parent_nonresident`, distinto da `nonresident_parent`, riservato agli indizi
su un figlio minorenne e il suo genitore. Nessun indizio sostituisce la conferma
nell’intervista o la valutazione dell’operatore.

Il conteggio è almeno quello dei ruoli riconosciuti (richiedente più conviventi).
Un numero esplicito maggiore viene conservato: l’intervista chiede le persone
ancora da identificare. Per un plurale senza numero, come «vivo con mia moglie e
figli», non si inventa il numero dei figli. Le banche note sono riconosciute anche
accanto a preposizioni o suffissi in altri alfabeti; le parole latine più lunghe
non sono abbinate per sottostringa. Conti e veicoli hanno negazioni locali e
quantità esplicite, oppure il singolare implicito di una dichiarazione di possesso.

I lessici sono in `extraction-lexicons.ts`: per aggiungere un termine, inserire la
forma letterale nella lista della lingua (`KIN_TERMS`, `VEHICLE_TERMS`,
`ACCOUNT_TERMS`, oppure `BANKS` per un istituto). Le liste `*_PATTERNS` contengono
frammenti regexp nominati, da estendere quando cambia la struttura della frase.
Aggiungere in `extraction.test.ts` un racconto concreto con risultato atteso e un
caso negativo vicino; eseguire `pnpm --filter @avanti/core test`.

Le cinque storie esatte della homepage e il risultato atteso sono esportati da
`@avanti/core/demo-stories`, un subpath di soli dati senza import o dipendenze dal
resto del core. Il test di accettazione le esegue senza AI; il frontend può usarle
per verificare che i propri segmenti non divergano.

Limiti noti: non è un parser generale e non comprende ogni errore ortografico,
dialetto, pronome anaforico o lingua mescolata. Parentele indirette («la madre di
mio marito»), racconti ipotetici e liste ambigue possono richiedere chiarimento.
Il collettivo «vivo con i miei genitori» propone madre e padre conviventi, da
confermare nell’intervista. Non identifica persone, titolarità dei conti o il nucleo legale; i
figli senza quantità restano da completare. L’assenza di un fatto estratto non
significa una risposta negativa.

Budget SQL, modalità dei pooler e prove su Postgres reale sono documentati in
[load-postgres.md](verification/load-postgres.md).
