# API Avanti

Base path `/api`, JSON UTF-8, backend Hono in Next runtime Node. Schemi request/response:
`@avanti/contracts`. Tutte le risposte sono `Cache-Control: no-store`. Errori nel formato
`ApiError`: messaggio sicuro, codice stabile e request ID; niente stack o SQL. Gli errori
di dominio dell'intervista sono nella lingua cittadino, gli errori infrastrutturali in italiano.

Ritentativi: le scritture che ripeterebbero un effetto visibile o una chiamata AI accettano
l'header facoltativo `Idempotency-Key` (16–128 caratteri `[A-Za-z0-9_-]`, un UUID va bene):
cittadino `POST /turn`, `/conversation`, `/conversation/confirm`, `/assistant`,
`/assistant/ask-desk`, `/documents`, `/submit` e `DELETE /documents/:id`; operatore
`POST /cases/:id/requests` e `/cases/:id/ai/ask`. Il client genera una chiave per azione e la
rimanda identica a ogni ritentativo: entro 24 ore il server risponde con il risultato del primo
tentativo (stato attuale ricostruito, o la risposta già salvata) senza ripetere effetto, AI o
storage, anche se due tentativi arrivano insieme, finché quel risultato è ancora l'ultimo per
l'azione: dopo un altro turno del cittadino, un fascicolo tornato per un'integrazione o una
richiesta già chiusa la stessa chiave esegue l'azione di nuovo. La versione attesa
(`expectedUpdatedAt`) è una precondizione e non fa parte dell'impronta. La chiave vale per
pratica e persona; riusata con un'altra rotta o un altro input dà `409 conflict`, malformata
`400 bad_request`. Senza
header il comportamento non cambia. Scelte e limiti in
[decisions/retry-safety.md](decisions/retry-safety.md).

`GET /api/status` restituisce `SystemStatus` solo agli admin del CAF autenticato:
componenti, contatori senza dati personali, job e versione. Contratto, esempio JSON,
scope e soglie in [SYSTEM_STATUS.md](SYSTEM_STATUS.md).

## Pubblico

| Metodo | Percorso             | Input                  | Risposta                                                                             |
| ------ | -------------------- | ---------------------- | ------------------------------------------------------------------------------------ |
| GET    | `/health`            | —                      | `{status:"ok",fallbackCount:number}`: processo API pronto, non prova provider remoti |
| GET    | `/practices?lang=it` | `Language`, default it | `PracticeSummary[]`, include coming_soon                                             |
| GET    | `/offices/:slug`     | slug pubblico          | `{office:Office,organization:OrganizationPublic}`                                    |
| POST   | `/leads`             | `PilotLeadRequest`     | 201 `{ok:true}`                                                                      |
| POST   | `/intake`            | `StartIntakeRequest`   | 201 `StartIntakeResponse`, token mostrato una volta                                  |

`privacyAccepted:true` obbligatorio per intake e lead. Coming soon non avviabili. La privacy
è presa visione; il CAF definisce basi giuridiche e deleghe, anche per gli altri membri.

## Cittadino

Capability in `/c/:token`: 32 byte casuali base64url, solo SHA-256 in DB, scadenza di default
60 giorni. Link scaduto: 410 `link_expired`; inesistente: 404. Nessun account cittadino. Un messaggio iniziale in tutte le lingue indica
assistenza automatica/AI, verifica umana e possibilità di rivolgersi allo sportello.
Il link è una credenziale: frontend/proxy devono oscurarlo dai log e applicare no-referrer.

| Metodo | Percorso dopo `/c/:token` | Input                                    | Risposta                                     |
| ------ | ------------------------- | ---------------------------------------- | -------------------------------------------- |
| GET    | ``                        | —                                        | `CitizenCase`                                |
| POST   | `/turn`                   | `IntakeTurn`                             | `IntakeTurnResponse` con `engine` opzionale  |
| PUT    | `/language`               | `UpdateLanguageRequest`                  | `CitizenCase`                                |
| POST   | `/documents`              | multipart `file`, `UploadDocumentFields` | 201 `CitizenCase`                            |
| PATCH  | `/documents/:id`          | `ReassignDocumentRequest`                | `CitizenCase`                                |
| DELETE | `/documents/:id`          | —                                        | `CitizenCase`                                |
| GET    | `/documents/:id/file`     | —                                        | allegato autorizzato                         |
| POST   | `/submit`                 | `SubmitCaseRequest`                      | `CitizenCase` con stato submitted            |
| GET    | `/export`                 | —                                        | ZIP: `dati.json` e file originali            |
| DELETE | ``                        | `DeleteOwnCaseRequest`                   | 204; 409 se non è la sua bozza (`canDelete`) |
| POST   | `/erasure-request`        | —                                        | `CitizenCase`; 409 se può cancellare da sé   |

`CitizenCase.privacy` dice al cittadino giorni di conservazione del CAF, cancellazione
automatica al più tardi (`deleteBy` = scadenza link + giorni), se può cancellare da solo
(`canDelete`: bozza mai inviata, in compilazione, aperta dal cittadino, fuori da famiglie e
rinnovi, senza assegnatario né note, senza alcun evento di audit con attore operatore) e
l'eventuale richiesta già fatta. Su un link ruotato la DELETE risponde 404 come un link mai
esistito: il client non la legge come cancellazione riuscita. Copia, cancellazione e
richiesta hanno la quota `citizenData` (5/min, 20/ora per link). La copia contiene solo la vista
del cittadino (con la sua nota all'invio e la conversazione con l'assistente), mai note interne,
audit o documenti riusati che il cittadino non vede; un file mancante o alterato è registrato
come `{op:"citizen_export", caseId, documentId, errorName}`; HEAD non legge file né registra. La cancellazione
usa `eraseCase` come retention e admin; la richiesta revoca il consenso agli inviti e non
cambia `updatedAt`. L'admin chiude una richiesta senza cancellare con
`DELETE /api/cases/:id/erasure-request` (204, idempotente). `CaseListItem.erasureRequestedAt`
la porta in coda e nel fascicolo. [Decisione](decisions/citizen-data-rights.md).

Intervista/upload modificabili in `intake` o `needs_citizen`. Oltre 60 documenti o 120 MB per
pratica l'upload risponde `409 case_full` (codice proprio, tradotto dal frontend). Invio richiede pratica e
intervista terminata; può contenere documenti mancanti, esplicitamente segnalati. La prima
completezza è fotografata al primo invio e non riscritta da integrazioni successive.

Nelle risposte `analysis.detectedLabel` è un'etichetta da mostrare, nella lingua di chi legge:
titolo del catalogo per un tipo noto (anno del documento, altrimenti della pratica), lettura AI
solo in italiano, mai un id interno; `null` se il tipo è sconosciuto e, nella vista del
cittadino, quando l'analisi è euristica (dedotta dal nome che il cittadino ha dato al file).
Il valore salvato nel database resta quello grezzo dell'analisi.

`turn`: text classifica/estrae; sotto confidenza 0,75 rimane la scelta esplicita della
pratica. answer valida tipi/opzioni/condizioni; edit rende prioritaria la domanda modificata e invalida dipendenze; skip ammesso solo
per domande opzionali; choose_practice riparte con risposte vuote quando cambia pratica.
AI SDK 7 propone, core convalida. Nessuna chiave/errore/timeout → euristica esplicita.

### Classificazione non disponibile e ripresa del racconto

`POST /c/:token/turn` restituisce `IntakeTurnResponse`: tutti i campi di `CitizenCase`
più **`unavailablePractice: PracticeId | null`**, sempre presente. È un esito del singolo
turno, non un campo persistente del fascicolo; GET, cambio lingua e upload restituiscono
`CitizenCase`. Un client che usa `CitizenCase.parse` deve passare a `IntakeTurnResponse.parse`
per leggere il nuovo campo (Zod elimina le chiavi estranee).

Con testo libero e classificazione affidabile `coming_soon`, HTTP **200**, messaggio
cittadino e risposta assistente salvati in `messages`, `unavailablePractice` valorizzato.
La pratica non viene avviata né sostituisce una pratica già scelta, e le risposte precedenti
restano conservate. Per mostrare alternative, caricare `GET /practices?lang=<language>`
e filtrare `availability !== "coming_soon"`; inviare `{type:"choose_practice",practiceId}`.
Il turno successivo restituisce `unavailablePractice:null` se non ha un nuovo esito indisponibile.
La rilettura del fascicolo conserva la conversazione e permette una nuova scelta.

Avvio `POST /intake` con `practiceId` indisponibile e turno `choose_practice`:
HTTP **400**, `ApiError.error.code = "practice_unavailable"`. Il client può tradurre questo
codice; il messaggio sicuro italiano usa lo stesso testo sotto. Nessun fascicolo viene
creato per un avvio rifiutato, nessuna risposta/chat cambia per una scelta rifiutata.

Testi della risposta assistente, deterministici anche con AI attiva, in `core/src/i18n.ts`
(chiave `unavailablePractice`):

| Lingua | Testo                                                                                                          |
| ------ | -------------------------------------------------------------------------------------------------------------- |
| it     | Questa pratica non si può ancora preparare con Avanti. Puoi sceglierne un’altra o chiedere allo sportello.     |
| en     | Avanti cannot prepare this service yet. You can choose another service or ask your office.                     |
| fr     | Avanti ne peut pas encore préparer ce dossier. Vous pouvez choisir un autre service ou contacter votre bureau. |
| es     | Avanti aún no puede preparar este trámite. Puedes elegir otro o consultar en la oficina.                       |
| ro     | Avanti nu poate pregăti încă acest dosar. Poți alege alt serviciu sau întreba la sediu.                        |
| uk     | Avanti ще не може підготувати цю справу. Ви можете обрати іншу послугу або звернутися до офісу.                |
| ar     | لا يمكن تحضير هذا الطلب مع Avanti بعد. يمكنك اختيار خدمة أخرى أو سؤال المكتب.                                  |
| bn     | Avanti এখনও এই কাজের নথি প্রস্তুত করতে পারে না। অন্য সেবা বেছে নিতে পারেন বা অফিসে জিজ্ঞাসা করতে পারেন।        |

Il racconto sull’ISEE universitario avvia la **raccolta** `isee_ordinario` con
`answers.university:true`; la scelta esplicita del catalogo `isee_universitario` resta
indisponibile. L’operatore riceve `practice.university_review` e `practice.full_dsu` nei
`findings` del dossier: [fonte e limiti](research/isee-universita.md).

### Minimo del nucleo e indizi da confermare

La domanda `household_count` espone `min` pari al numero dei ruoli già proposti,
richiedente incluso (default 1). Dopo la conferma, `answers.members` prevale sui ruoli
estratti. Modificare l’elenco aggiorna conteggio e minimo; per ridurre il nucleo occorre
prima correggere l’elenco. Una risposta intera positiva sotto `min` restituisce 400
`bad_request` con spiegazione nella lingua cittadino, ad esempio «Hai detto che vivi
con il tuo coniuge: siete almeno 2.»; formati, frazioni e limiti massimi usano la
validazione ordinaria. L’errore non cambia le risposte salvate.

`answers.household_roles` contiene i ruoli del contratto e `household_relations` le
relazioni, in ordine senza richiedente: `madre`, `padre`, `coniuge`, `figlio`, `fratello`,
`sorella`, `nonno`, `nonna`, `coinquilino`. Gli ultimi cinque hanno ruolo `altro`.
Dopo la conferma dell’elenco i ruoli si riallineano ai membri e le relazioni proposte
si svuotano, perché il contratto dei membri non conferma una parentela più precisa.

Per Monobank, PrivatBank, BBVA, Banca Transilvania, BCR e bKash l’estrazione conserva
`account_bank_<index>` e segnala `answers.foreign_institution_review:true`:
`practice.foreign_institution_review` nel dossier **operatore**, senza dedurre il paese
solo dal marchio. `foreign_assets:true` richiede un’indicazione esplicita di beni/conti
all’estero. bKash non è precompilato come deposito: il tipo va confermato.
«Mutuo sulla casa» propone `housing:"owned"`, `properties_count` almeno 1 e
`mortgage_review:true`; `practice.mortgage_review` ricorda al CAF la verifica.
`property_mortgage_<index>` resta da confermare perché la domanda riguarda il residuo
al 31/12/2025, non il mutuo attuale.

Upload massimo **4 MiB file**, richiesta multipart 4 MiB + 128 KiB (entro il limite Vercel
4,5 MB). PDF leggibile dal parser o immagine riconosciuta da magic bytes, MIME dichiarato
verificato se presente (mismatch: 415). Nome sanificato, SHA-256 sui byte originali. `checklistItemId` esplicito deve
appartenere al fascicolo; auto-abbinamento solo a una singola voce candidata. In presenza
di più membri/conti serve scelta umana. Riassegnare a null lascia il documento non abbinato.

Quando cambiano i requisiti, documenti conservati e restituiti non abbinati; revisioni
persistono sugli ID rimasti applicabili. Modificare i file di una voce invalida la verifica
precedente. I membri mantengono gli UUID in `answers.members`: rimandare `MemberInput.id`
negli edit; i vecchi input senza ID restano accettati. La rimozione di un membro stacca i suoi
documenti e annulla le revisioni relative. Download sempre attachment, `filename*`
UTF-8 e `nosniff`. Storage key e URL Blob mai esposti.
Timeout/OOM del parser PDF restituiscono 503 con invito a riprovare, file non valido 415.

«Pronto» ha un solo significato, in `@avanti/core/readiness`, per `progress.documentsDone`,
la coda della console e ogni conteggio della pagina del cittadino. Contano solo le voci
obbligatorie, ognuna in uno di tre stati che sommati danno `documentsRequired`:
**pronta** (verificata o non necessaria per lo sportello, oppure con un file letto senza
problemi bloccanti: letto, non ancora verificato), **in lettura** (almeno un file allegato
ancora `processing`, per esempio il retro di una tessera: il cittadino non deve fare nulla, ma la
lettura può trovare un problema),
**da fare** (`missing`, `issue`, `rejected`). Lo stato `issue` vale per tutta la voce: un file
buono accanto a uno fallito non la rende pronta. Il «X di Y verificati» del dossier conta
invece le decisioni dell'operatore su tutte le voci.

L'invio restituisce 409 se esistono upload attivi o documenti ancora `processing`.
Una reservation persistita prima di consumare il body impedisce l'invio anche
tra istanze API. Il lease dura 10 minuti; upload tardivi sono rifiutati e i file
recuperati dal cleanup. Doppio invio: un solo evento, la seconda richiesta riceve
409 senza riscrivere contatti/data. PDF con `/Encrypt` e file vuoti: 415.

## Autenticazione e console

Cookie `avanti_session`, HttpOnly, SameSite=Lax, Secure in produzione, path `/api`, durata
scorrevole 8 ore, rinnovata anche sui GET entro il cap assoluto di 12 ore. Solo hash del token salvato. Origin deve coincidere con l’origine della richiesta o con `PUBLIC_APP_URL` per
login/logout e modifiche operatore. Se Next normalizza il nome host dell’URL, si usa
anche l’header Host effettivo con lo stesso protocollo. Se manca Origin, è accettato soltanto
`Sec-Fetch-Site: same-origin`; un Origin presente e diverso resta rifiutato.

| Metodo | Percorso                                 | Input                                | Risposta                                          |
| ------ | ---------------------------------------- | ------------------------------------ | ------------------------------------------------- |
| POST   | `/auth/login`                            | `LoginRequest`                       | `Operator` + cookie                               |
| POST   | `/auth/logout`                           | —                                    | `{ok:true}`, sessione revocata                    |
| GET    | `/auth/me`                               | —                                    | `Operator`                                        |
| GET    | `/cases`                                 | `CaseListQuery`                      | `CaseListResponse`                                |
| POST   | `/cases`                                 | `CreateCaseRequest`                  | 201 `CreateCaseResponse`, link mostrato una volta |
| POST   | `/cases/:id/link`                        | `Id` (path), nessun body             | `RegenerateLinkResponse`, URL mostrato una volta  |
| GET    | `/cases/:id`                             | —                                    | `CaseDossier`, senza transizione di stato         |
| GET    | `/cases/:id/dsu-sheet`                   | `Id`                                 | `DsuSheet` o `null`, audit `dsu_sheet.viewed`     |
| GET    | `/cases/:id/citizen-handoff`             | `Id`                                 | `CitizenHandoff`, documenti da portare bilingue   |
| POST   | `/cases/:id/citizen-handoff/events`      | `RecordCitizenHandoffRequest`        | 204, evento in cronologia senza testo             |
| PATCH  | `/cases/:id`                             | `UpdateCaseRequest`                  | `CaseDossier`                                     |
| POST   | `/cases/assign`                          | `AssignCasesRequest`                 | `AssignCasesResponse`, solo admin                 |
| POST   | `/cases/:id/checklist/:itemId/review`    | `ReviewChecklistItemRequest`         | `CaseDossier`                                     |
| POST   | `/cases/:id/requests`                    | `RequestFromCitizenRequest`          | `CaseDossier`                                     |
| GET    | `/cases/:id/export?format=json`          | `ExportFormat` json o pdf            | allegato completo, evento audit di accesso        |
| GET    | `/cases/:id/documents/:docId/file`       | —                                    | allegato autorizzato, evento audit di accesso     |
| POST   | `/cases/:id/documents`                   | multipart come `/c/:token/documents` | `CaseDossier`, 201 o 200 se il file c’era già     |
| PATCH  | `/cases/:id/documents/:docId`            | `ReassignDocumentRequest`            | `CaseDossier`, anche per i file del cittadino     |
| DELETE | `/cases/:id/documents/:docId`            | —                                    | `CaseDossier`, solo per i file dello sportello    |
| GET    | `/cases/:id/answers`                     | —                                    | `CaseInterview`, domande in italiano              |
| POST   | `/cases/:id/answers/preview`             | `UpdateAnswersRequest`               | `AnswersPreview`, nessuna scrittura               |
| PATCH  | `/cases/:id/answers`                     | `UpdateAnswersRequest`               | `UpdateAnswersResponse`                           |
| GET    | `/cases/:id/documents/archive`           | `Id`                                 | ZIP degli originali, audit senza dati personali   |
| GET    | `/metrics?from=2027-01-01&to=2027-01-31` | `MetricsQuery`                       | `Metrics`                                         |

Una password temporanea scaduta (7 giorni dalla creazione o dal reset) dà 401 con il messaggio «La password temporanea è scaduta…», solo se la password è corretta; altrimenti il messaggio resta quello uniforme. Le richieste JSON oltre 256 KB ricevono 413 «Richiesta troppo grande.».

**Modalità sportello.** L’operatore scrive il contenuto al posto del cittadino. Caricamento, limiti,
controlli e analisi passano dalla stessa funzione dell’upload del cittadino (`document-upload.ts`).
Il documento porta `desk.operatorName` (al cittadino arriva `null`) e il cittadino riceve 409 se prova
a spostarlo o eliminarlo. `PATCH /cases/:id/answers` richiede `expectedUpdatedAt` e accetta una
modifica per volta (`practice`, `answer`, `skip`, `contact`); l’upload non lo richiede perché aggiunge
e non sovrascrive. Entrambi accettano `Idempotency-Key`. Una pratica `closed` risponde 409, quella di
un altro CAF 404. Una scrittura riporta `submitted` e `ready` in `in_review`, e anche `needs_citizen`
quando la richiesta indicava dei documenti e non ne manca più nessuno; una «quasi pronta» calcolata
prima viene ritirata. `PATCH /cases/:id` accetta `intake → in_review`: le domande devono essere
complete e serve il nome, come per l’invio del cittadino.

`GET /cases/:id/documents/archive` restituisce tutti gli originali della pratica in un solo
ZIP (`application/zip`, `Cache-Control: no-store`), per caricarli nel gestionale del CAF.
Ordine e nomi vengono da `documentArchivePlan` in `@avanti/core/document-archive`, lo
stesso che la console usa per dire cosa conterrà: persona per persona come nel fascicolo,
`NN Persona - Documento (k di n).ext`, al massimo 140 byte UTF-8 (il percorso completo resta
sotto il limite di Esplora risorse di Windows), senza separatori di percorso né caratteri di
controllo; i file non abbinati chiudono l'elenco come «Altri documenti». Restano fuori i
documenti delle voci rifiutate o segnate «non serve» e ogni file con `rejectedAt`: un file
rifiutato resta fuori anche dopo che il cittadino ne ha caricato il sostituto (l'upload
cancella la decisione e la voce torna «caricata» con entrambi i file). Le voci sono «stored»
(PDF e foto sono già compressi), nomi UTF-8 (bit 11 e campo Info-ZIP Unicode Path 0x7075 per
gli strumenti più vecchi), date in ora di Roma. L'archivio si scrive mentre parte e legge un
file solo quando il client ha preso il precedente (al massimo 4 MB in memoria); non viene
mai salvato: dopo cancellazione o fine conservazione non c'è nulla da rimuovere. Se il client
chiude la connessione, la lettura in corso dallo storage si interrompe.

`Content-Length` è esatto e calcolato prima di leggere i file: un download interrotto è un
errore nel browser, mai un file più corto che sembra completo. Ogni file deve avere la
dimensione e lo SHA-256 registrati: un file illeggibile o diverso interrompe il download
(meglio di uno ZIP incompleto) e scrive nel log solo `op`, ID pratica, ID documento e nome
dell'errore (`ArchiveIntegrityError` per un file alterato). La console salva lo ZIP solo se
termina con il record finale `PK\x05\x06`. `HEAD` restituisce le stesse intestazioni senza
leggere file né registrare eventi. Nessun documento: 404 «In questa pratica non ci sono
documenti da scaricare.». Audit `documents.archive_downloaded` con `documents` e `bytes`,
registrato prima del primo byte. Limite: 6/minuto e 60/ora per operatore, 60/minuto per IP
fidato. Su Vercel il percorso ha una route Next dedicata con `maxDuration = 300` (le altre API
restano a 120 s): fino a 120 MB di originali anche su una connessione lenta.

`DocumentSummary.rejectedAt` (contratto, `null` se il file non è mai stato rifiutato) dice quando il file è stato
rifiutato: lo imposta «Rifiuta» su tutti i file della voce, lo azzera ↺ sulla voce e lo
spostamento del file su un'altra voce. La console lo mostra come «rifiutato in precedenza»
accanto al file e calcola lo stesso piano dello ZIP. Una richiesta d'integrazione non lo
imposta: può chiedere una pagina mancante, non dire che il file è sbagliato.

Ogni accesso è filtrato per organizzazione della sessione. Sedi, assegnatari e documenti
di altri tenant restituiscono 404. Operatore vede sempre italiano nei testi di dominio;
le risposte libere e i messaggi del cittadino conservano l'originale per non alterare prove.
Il dossier non ricostruisce il token cittadino (`citizenLink:null`).

Le scritture PATCH `/cases/:id`, POST revisione checklist e POST richieste di
integrazione richiedono `expectedUpdatedAt` uguale alla versione letta nel dossier.
La precondizione viene verificata sotto lock; mancanza o mismatch restituiscono
409 `conflict` con invito a ricaricare e controllare le modifiche, senza applicare
la scrittura. `updatedAt` cresce almeno di 1 ms anche a clock fermo o arretrato;
le modifiche dei documenti e il completamento dell'analisi invalidano lo snapshot.
Il campo resta opzionale nel tipo condiviso durante l'integrazione frontend, ma
la sua omissione non consente una scrittura. Non recuperare una versione nuova
per fare retry automatici: conserverebbe il rischio di sovrascrittura.

La rigenerazione ruota subito il token e rinnova la scadenza dal clock corrente secondo
`linkDays` del CAF (default 60 giorni). `RegenerateLinkResponse` contiene `{url, expiresAt}`;
solo SHA-256 del nuovo token viene salvato. Audit `case.link_regenerated` senza dati personali.
Pratica chiusa o cancellata nello stesso CAF: 409 `conflict` con messaggio esplicito;
inesistente o di altro CAF: 404. Il vecchio token restituisce 404, perché il suo hash
non identifica più una pratica. Richieste già autenticate, incluse upload in corso,
ricontrollano l’hash e falliscono con 410 `link_expired` se il link è stato sostituito;
l’upload annulla il salvataggio e rimuove il file o lo mette nel retry di cancellazione.

`Finding.operatorMessage` è il testo italiano di revisione, opzionale per compatibilità
con le analisi persistite precedenti. Tutti i findings generati lo valorizzano.
Nel dossier e negli export anche `message` usa questo testo, per renderlo disponibile ai
client esistenti. Nel flusso cittadino `message` resta localizzato e `operatorMessage`
viene omesso. [Inventario completo prima/dopo](verification/link-regeneration.md).

Il dossier e gli export JSON/PDF includono `dsuSheet`: solo ISEE ordinario, valori
con fonte per campo e riferimenti al modello DSU 2026. Gli importi/date documentali
non estratti sono `null`, con documento verificato da consultare; precompilati INPS/AdE
a cura del CAF. Il PDF termina con «Prospetto DSU». La consultazione dedicata
registra un audit senza metadata personali e non modifica stato o `updatedAt`.
Inventario e limiti in [dsu-prospetto.md](research/dsu-prospetto.md).

Lista ordinata per updatedAt e id decrescenti, cursore opaco base64url, limite default 50,
max 100. Con `sort=waiting` l'ordine è per primo invio (`submittedAt`) e id crescenti, le
pratiche mai inviate in fondo (indice `cases_org_status_submitted_idx`); il cursore vale solo
per l'ordinamento che l'ha prodotto, altrimenti 400. Con `erasure=requested` restano solo le
pratiche con una richiesta di cancellazione aperta, in ogni stato, per data della richiesta (la
scadenza art. 12(3) più vicina) e id crescenti; prevale su `sort`. `erasureRequests` conta le
richieste aperte di tutta l'organizzazione, qualunque filtro. Counts applica filtri della lista escluso lo stato selezionato. Il cursore non è
una snapshot: modifiche concorrenti possono cambiare le pagine; ricaricare la prima pagina.

Stati: submitted → in_review → ready → closed; in_review → needs_citizen → submitted
quando il cittadino reinvia, oppure needs_citizen → in_review. ready può tornare in_review.
Closed non modificabile nello stato. Ready richiede intervista completa, assenza blocker e
ogni voce obbligatoria verificata o motivatamente esentata. Rifiuto/esenzione richiedono nota.
Integrazione preserva messaggio italiano; traduzione AI se disponibile, altrimenti avviso
localizzato con originale visibile (mai spacciato per traduzione). Header `X-Avanti-Engine`.

### Attesa in coda

Ogni voce `submitted` senza assegnatario ha `waiting: {since, days, overdue}`: `since` è il
primo invio (un reinvio dopo un'integrazione non azzera l'attesa), `days` i giorni di
calendario italiani trascorsi, `overdue` vero oltre **2 giorni lavorativi** (lunedì–venerdì,
festività nazionali escluse, patroni locali no; fuso Europe/Rome, stessa ora: venerdì 16:00 →
martedì 16:00). Le altre voci hanno `waiting: null`; il dossier non lo valorizza.
`waitingOverdue` conta le pratiche in ritardo con i filtri della lista escluso lo stato.
Il calcolo è in `@avanti/core` (`queueWaitCutoff`): il server traduce la soglia in un istante
e il conteggio resta un confronto su indice.

### Assegnazione in blocco

`POST /api/cases/assign` (solo admin, ricontrollato sotto lock con la sessione):

```json
{
  "assigneeId": "operator-id",
  "cases": [{ "id": "case-1", "expectedUpdatedAt": "2027-01-18T09:00:00.000Z" }]
}
```

Da 1 a 100 pratiche distinte, ciascuna con l'`updatedAt` letto in coda; `assigneeId: null`
toglie l'assegnazione. Destinatario dello stesso CAF (altrimenti 404) e attivo (altrimenti
409, nulla viene assegnato). Una sola transazione con un esito per pratica, nell'ordine della
richiesta: `assigned` (versione avanzata, audit `case.assigned` con `{bulk:true}`, senza dati
personali), `unchanged` (già in quello stato, nessuna scrittura), `conflict` (cambiata dalla
lettura: non toccata, `updatedAt` attuale per ricontrollare), `not_found` (inesistente o di
un altro CAF, indistinguibili). Scelta motivata: nel picco la coda cambia di continuo e un
lotto tutto-o-niente fallirebbe per una sola pratica; nessuna pratica cambiata viene
sovrascritta. Limite 20/minuto e 200/ora per admin, 200/minuto per IP.

### Avviso e elenco per il cittadino

Chi lascia solo il telefono non riceve email di integrazione o di pratica pronta; chi non ha
uno smartphone non apre il link. `GET /cases/:id/citizen-handoff` restituisce ciò che
l'operatore consegna a queste persone: riferimento, sportello (indirizzo, orari, link di
prenotazione), nome della pratica e le voci ancora `missing`, `rejected` o `issue`, prima le
obbligatorie. Ogni voce ha il titolo come lo vede il cittadino nella sua lingua (`title`, può
contenere nomi e banche dalle risposte), lo stesso in italiano (`titleIt`), il titolo di
catalogo senza dati personali in entrambe le lingue (`genericTitle`, `genericTitleIt`: è quello
che la console mette nei messaggi WhatsApp/SMS, come fanno già le email), «dove lo trovo» e la
nota dello sportello. I titoli seguono l'anno della pratica (`practice_year`), come la checklist e
le email: entrambi usano `genericChecklistTitle` di `@avanti/core`. `interviewComplete:false`
avvisa che l'elenco può ancora crescere. In `needs_citizen`, `request` porta l'ultima richiesta
dello sportello senza l'elenco delle voci aggiunto in coda: `text` è ciò che il cittadino ha
letto (la traduzione, oppure senza AI l'avviso localizzato che rimanda all'originale) e `textIt`
l'originale italiano; negli altri stati è `null`. Stesso CAF della sessione,
altrimenti 404; limite degli export (20/minuto per operatore).

`POST /cases/:id/citizen-handoff/events` con `{channel}` (`whatsapp`, `sms`, `copy`, `print`)
registra che un avviso o una stampa sono stati preparati: eventi `citizen.notice_whatsapp`,
`citizen.notice_sms`, `citizen.notice_copied` in cronologia, `citizen.checklist_printed` anche nel
registro attività perché mette dati personali su carta. Nessun testo, nessun metadato; non
modifica `updatedAt` (un collega con il fascicolo aperto non riceve un conflitto). Non certifica
l'invio: il messaggio parte dall'app dell'operatore. Body con campi in più: 400. Limite proprio
(`handoff`): 30/minuto e 300/ora per operatore, 300/minuto per IP; la console mostra il 429.

## Metriche e limiti

Date reali YYYY-MM-DD, entrambe incluse, giorni civili **Europe/Rome**, massimo 366 giorni. Sede opzionale;
organizzazione sempre derivata dalla sessione. Avvii da createdAt, invii da primo submittedAt,
pronti da eventi review.completed; aggregati per pratica/lingua e giorno. Completezza e
tasso integrazioni riferiti ai fascicoli del cohort inviato nell'intervallo; nessun dato → null.
Baseline deriva esclusivamente dalle impostazioni dichiarate dal CAF (demo esplicitamente fittizia).

Minuti cittadino: creazione → primo invio, intervallo trascorso con pause e attese. Il tempo di
revisione non è restituito: su un giorno e uno sportello sarebbe il lavoro di una persona.

Rate limit persistente su HMAC di identità/categoria/finestra. Capability come identità
principale per turni (60/minuto, 400/ora) e upload (30/minuto, 120/ora); tetti IP
rispettivamente 1.500/minuto e 15.000/ora, 400/minuto e 4.000/ora. Nuove pratiche pubbliche:
40/minuto e 60/ora per IP. Login/password: 10/minuto per email, 100/minuto per IP;
password anche per operatore. Export e rigenerazione link: ciascuno 20/minuto per operatore,
200 per IP, in bucket separati; integrazioni:
30/minuto per operatore, 300 per IP. Lead: 5/minuto per IP. Finestre fisse dalla prima
richiesta; la guardia al minuto consente il burst senza attendere una ricarica continua.
429 `rate_limited` con `Retry-After` in secondi e messaggio localizzato per la pratica
(o lingua validata di intake); upload simultanei 4/pratica/istanza, `Retry-After:5`.
IP solo da trasporto/proxy fidato; Vercel usa x-real-ip, altri proxy ultimo hop di
x-forwarded-for. In locale senza IP restano capability/email. Non abilitare TRUST_PROXY
su server direttamente accessibile che accetta header arbitrari.

Provider AI/Blob/Postgres remoto non provati dalla suite locale. I modelli DSU/730 2027
richiedono aggiornamento normativo prepilota; beta non sostituisce la revisione dello sportello.

## Manutenzione

`GET /api/cron/maintenance` richiede `Authorization: Bearer <CRON_SECRET>`. Nessuna
sessione operatore richiesta. Il job elimina sessioni e bucket scaduti e ritenta le
cancellazioni storage; risponde `{ok:true}`, oppure `{ok:true,skipped:true}` entro il
cooldown di un minuto. Un segreto assente o errato dà 401. Compatibile con Vercel Cron;
è pianificato ogni giorno alle 03:00 UTC in `apps/web/vercel.json`, con `CRON_SECRET`
in Production. Le Preview non hanno cron automatico; dettagli in [DEPLOY](DEPLOY.md). Nessun purge globale durante i POST utente.

## Amministrazione dei CAF pilota

Tutte le risorse amministrative sono limitate all’organizzazione della sessione.
Le mutazioni richiedono il controllo Origin della console. Un operatore normale
riceve `forbidden`; un id di un’altra organizzazione riceve `not_found`.

| Metodo | Percorso                        | Input                   | Risposta                          |
| ------ | ------------------------------- | ----------------------- | --------------------------------- |
| POST   | `/auth/password`                | `ChangePasswordRequest` | `Operator`                        |
| GET    | `/settings`                     | —                       | `OrganizationSettings`            |
| PATCH  | `/settings`                     | `PatchSettingsRequest`  | `OrganizationSettings`            |
| GET    | `/operators`                    | —                       | `OperatorSummary[]`               |
| POST   | `/operators`                    | `CreateOperatorRequest` | `TemporaryPasswordResponse` (201) |
| PATCH  | `/operators/:id`                | `UpdateOperatorRequest` | `OperatorSummary`                 |
| POST   | `/operators/:id/reset-password` | —                       | `TemporaryPasswordResponse`       |
| POST   | `/offices`                      | `OfficeInput`           | `Office` (201)                    |
| PATCH  | `/offices/:id`                  | `UpdateOfficeRequest`   | `Office`                          |
| DELETE | `/cases/:id`                    | `DeleteCaseRequest`     | 204                               |

`/auth/password` è disponibile a ogni operatore e condivide il limite login
(10 tentativi/minuto per email e, dove disponibile, IP fidato). Verifica la password
attuale, rifiuta una nuova password uguale e revoca le altre sessioni mantenendo
quella corrente. Login e `/auth/me` includono `mustChangePassword`; quando è vero,
solo `/auth/me`, `/auth/password` e `/auth/logout` sono consentiti. Le altre rotte
restituiscono `forbidden` con «Cambia la password per continuare.».

Creazione e reset restituiscono una password temporanea casuale di 20 caratteri
una sola volta, salvata esclusivamente come hash. Il reset revoca tutte le sessioni.
Gli operatori disattivati non possono accedere e ricevono lo stesso errore delle
credenziali errate. La lista include gli inattivi, è ordinata per nome e riporta
l’ultimo login riuscito. Un admin non può disattivarsi, declassarsi o reimpostare
la propria password attraverso la rotta admin; deve restare un admin attivo.

Il nome dello sportello è unico all’interno dell’organizzazione: su create ed edit
il confronto ignora maiuscole/minuscole e spazi ai bordi. Un duplicato restituisce
HTTP 409, codice `conflict` e messaggio «C'è già uno sportello con questo nome.».
Lo stesso nome è consentito in organizzazioni diverse; rinominare lo sportello
senza cambiarne il nome normalizzato è consentito.

Lo slug pubblico dello sportello è ASCII, generato da città e nome. Se il nome
normalizzato coincide con la città o inizia con la città seguita da un separatore,
la città non viene aggiunta di nuovo: «Milano Centro» a Milano diventa
`milano-centro`. Lo slug resta unico nel sistema, con suffisso numerico in caso di
collisione, e invariato dopo gli edit di nome o città.
`linkDays` vale per nuovi link e rigenerazioni, senza cambiare la scadenza dei link esistenti.
`OrganizationSettings` include
anche `notifyCitizenReady` e `notifyOperatorDigest`, booleani false per default:
email al cittadino al passaggio a “pronta” e riepilogo giornaliero per gli operatori
attivi. `PATCH /settings` conserva le preferenze omesse; input non booleani sono
rifiutati. Accetta anche `expected`, con lo stesso schema: per ogni campo cambiato, il valore
che il client aveva letto. Se nel frattempo quel campo è cambiato sul server, la risposta è
`409 conflict` con i campi in `error.fields` e non si salva nulla; un valore uguale a quello
salvato non è un cambio e non va nel registro. Rimettere `nearReadyMode: "visible"` dopo la
sospensione automatica riattiva il suggerimento (e registra `near_ready.resumed`) solo se
`expected.nearReadyMode` dice la modalità sospesa: un modulo aperto prima della sospensione
non la annulla. Il corpo completo è `PatchSettingsRequest` nel contratto.
Nessun nuovo endpoint è necessario per l'invio: outbox e dispatch in
background dopo il commit, cron per digest e recupero dei retry.
I testi email sono in otto lingue; destinatario assente significa nessuna notifica
cittadino. [Configurazione e retry](DEPLOY.md#notifiche-email-e-outbox).

`retentionDays` viene applicato dal cron ai
fascicoli chiusi o scaduti da più del periodo configurato (25 per esecuzione).
La cancellazione manuale richiede il riferimento, senza distinzione maiuscole/minuscole.
Entrambe rimuovono DB e file, con tombstone/retry e audit senza contenuti personali:
vedi [SECURITY.md](SECURITY.md#retention-e-diritti).

## Registro attività (solo admin del CAF)

| Metodo | Endpoint            | Input        | Risultato                                                |
| ------ | ------------------- | ------------ | -------------------------------------------------------- |
| GET    | `/audit`            | `AuditQuery` | `AuditPage`, eventi in ordine decrescente per istante/ID |
| GET    | `/audit/export.csv` | `AuditQuery` | CSV sicuro, massimo 5.000 righe; evento `audit.exported` |

Filtri: `from` incluso e `to` escluso (timestamp ISO con offset esplicito),
`operatorId` per attore o account interessato, `reference` per codice pratica esatto,
`action` per categoria. `limit=50` di default (1–100), `cursor` opaco restituito da
`nextCursor`. Un cursore con tenant/filtri diversi è rifiutato con 400. L’export
ignora `limit` e usa il cursore come posizione iniziale; oltre il limite di righe
restituisce 400, chiedendo filtri più stretti. Entrambe le rotte rispondono 401 senza
sessione valida, 403 per operatori non admin/password temporanea; non accettano un
tenant client. Valori di operatori/pratiche estranei non rivelano la loro esistenza.

Gli eventi hanno `at` con l’offset Europe/Rome al momento dell’azione, attore con
ID tecnico, etichetta italiana, riferimento pratica anche dopo cancellazione e
dettagli limitati a conteggi/flag. Nessun nome o email nel DTO. Catalogo completo,
contratti e verifiche in [verification/audit-log.md](verification/audit-log.md).

## Verifica in due passaggi degli operatori

I nuovi contratti in `@avanti/contracts` servono a distinguere la sessione limitata
nel login e a condividere con l'interfaccia Account richieste, risposte e impostazione
obbligatoria. `LoginResponse` è `Operator | MfaChallenge`; `Operator` aggiunge
`mfaEnabled` e `mustSetupMfa`, `OperatorSummary` aggiunge `mfaEnabled`.
Le API mantengono il cookie `avanti_session`, HttpOnly e Secure in produzione.
Tutte le POST/PATCH richiedono `Origin` autorizzata; nessun token nel JSON.

| Metodo e percorso                              | Corpo                                                  | Risposta 200                                                                                                                                                                       |
| ---------------------------------------------- | ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/auth/login`                         | `{ "email": "operatore@example.it", "password": "…" }` | `Operator`, oppure `{ "mfaRequired": true, "expiresAt": "2027-01-05T10:05:00.000Z" }`                                                                                              |
| `GET /api/auth/me`                             | —                                                      | stesso tipo `LoginResponse`; sessione limitata restituisce solo il challenge                                                                                                       |
| `POST /api/auth/mfa/verify`                    | `{ "code": "123456" }` oppure codice di recupero       | `Operator`; cookie ruotato                                                                                                                                                         |
| `GET /api/auth/mfa/status`                     | —                                                      | `{ "enabled": true, "required": false, "recoveryCodesRemaining": 10, "setupPending": false }`                                                                                      |
| `POST /api/auth/mfa/setup/start`               | `{ "currentPassword": "…" }`                           | `{ "secret": "<32 caratteri base32>", "otpauthUri": "otpauth://totp/Avanti%3Aoperatore%40example.it?secret=…&issuer=Avanti&algorithm=SHA1&digits=6&period=30", "expiresAt": "…" }` |
| `POST /api/auth/mfa/setup/confirm`             | `{ "code": "123456" }`                                 | `{ "recoveryCodes": ["01234567-89abcdef-01234567-89abcdef", "… altri nove …"] }`; cookie ruotato                                                                                   |
| `POST /api/auth/mfa/disable`                   | `{ "currentPassword": "…", "code": "123456" }`         | `{ "ok": true }`; cookie ruotato                                                                                                                                                   |
| `POST /api/auth/mfa/recovery-codes/regenerate` | `{ "currentPassword": "…", "code": "123456" }`         | `{ "recoveryCodes": ["… dieci nuovi codici …"] }`                                                                                                                                  |
| `PATCH /api/settings`                          | `{ "mfaRequired": true }`                              | `OrganizationSettings`, ora con `mfaRequired` (solo admin)                                                                                                                         |
| `POST /api/operators/:id/reset-mfa`            | `{}`                                                   | `OperatorSummary` con `mfaEnabled: false` (solo admin dello stesso CAF)                                                                                                            |

Schemi delle richieste: `MfaVerifyRequest`, `MfaSetupStartRequest`,
`MfaSetupConfirmRequest`, `MfaSensitiveRequest`, `MfaResetRequest`.
Schemi delle risposte: `MfaChallenge`, `MfaStatus`, `MfaSetupResponse`,
`MfaRecoveryCodesResponse`. I codici di recupero contengono quattro gruppi di otto
cifre esadecimali, senza distinzione maiuscole/minuscole. I TOTP hanno sei cifre,
inclusi eventuali zeri iniziali: conservarli come stringhe.

Dopo la sola password, chi ha MFA attiva dispone per cinque minuti esclusivamente
di `/auth/me`, `/auth/mfa/verify`, `/auth/logout` e di un nuovo login. Anche le API
pubbliche sono bloccate se ricevono quel cookie. `/auth/me` non rinnova la scadenza.
Solo il successo del secondo fattore aggiorna `lastLoginAt` e registra l'accesso
riuscito. Verifica fallita: `401 unauthorized`, «Verifica non riuscita. Controlla le
credenziali e riprova.»; superamento del limite: `429 rate_limited` con `Retry-After`.
Dieci richieste POST MFA/minuto per account (condivise fra operazioni e sessioni),
cento/minuto per IP fidato, bucket separati dal login password.

Quando MFA è obbligatoria e non attiva, il login restituisce `Operator` con
`mustSetupMfa: true` e crea una sessione `mfa_setup` di cinque minuti. Sono ammessi
solo me, logout, login, cambio password, stato MFA, avvio e conferma configurazione.
Se `mustChangePassword` è true, il cambio password precede la configurazione MFA;
la rotazione conserva il limite di cinque minuti e lo stato limitato. Anche le
sessioni precedenti senza MFA sono bloccate appena l'organizzazione la richiede.
Un `403 forbidden` indica il passo necessario; non apre la console. Una sessione
già emessa come `mfa_setup` resta limitata fino alla conferma o a un nuovo login,
anche se nel frattempo viene tolto l’obbligo nell’organizzazione.

La conferma consuma già il TOTP: attendere un nuovo codice per un login successivo.
Avvio e conferma devono usare la stessa sessione; un secondo avvio sostituisce il
segreto ancora non confermato. Configurazione scaduta: avviare di nuovo, oppure
rifare il login se è scaduta anche la sessione. Dopo conferma non esiste un endpoint
per rileggere segreto o codici di recupero. Le risposte di conferma e rigenerazione
vanno mostrate una volta, senza salvataggio nei log, URL, analytics o storage browser.
La perdita della risposta richiede rigenerazione autenticata o reset admin.

Attivazione, disattivazione e reset revocano tutte le sessioni precedenti, incluse
quelle in attesa. Disattivazione: `409 conflict` se MFA è obbligatoria. Reset:
`409 conflict` sul proprio account, `404 not_found` per operatore inesistente o di
altro CAF. Il reset elimina entrambi i fattori alternativi (TOTP e recupero); con
obbligo attivo il prossimo login richiede una nuova configurazione.
`auth.mfa_failed` produce al massimo un evento per account/finestra di 60 secondi.
Il registro include inoltre `auth.mfa_enabled`, `auth.mfa_disabled`,
`auth.mfa_recovery_used`, `auth.mfa_recovery_regenerated`, `operator.mfa_reset`.

Anche `pnpm admin:export` richiede un codice se l'admin ha MFA attiva; il prompt è
nascosto e non accetta credenziali negli argomenti. `OrganizationExportRequest.login`
aggiunge `code` opzionale; l'obbligo MFA senza configurazione nega l'export.

## Registro dei tempi del pilota

Attivo solo con `settings.pilotTimings` (default `false`, `PATCH /settings` dell'admin): altrimenti
ogni endpoint risponde 409. Aperto a operatori e admin del CAF; una pratica o uno sportello di un
altro CAF danno 404. `Operator.pilotTimings` dice alla console se mostrare il cronometro. Schemi in
`@avanti/contracts` (`pilot-timings.ts`).

| Endpoint                      | Cosa fa                                                                                                                                       |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /cases/:id/timing`       | Secondi della pratica aperta, solo a chi l'ha in carico (`visible`); `null` a pratica chiusa; `final` quando il mese è nel rapporto           |
| `POST /cases/:id/timing`      | `{seconds}` 1–7200, **aggiunti**: due colleghi possono lavorare la stessa pratica                                                             |
| `PUT /cases/:id/timing`       | `{minutes}` 1–600 sostituisce il totale; `null` lo toglie                                                                                     |
| `PUT /cases/:id/first-visit`  | `{completeAtFirst, missing[]}`: solo categorie della checklist                                                                                |
| `GET /pilot-timings`          | Conteggi delle ultime 13 settimane e ultimi 20 casi senza Avanti, senza minuti                                                                |
| `POST /pilot-timings`         | Caso del percorso abituale. Schema `strict`: un campo in più è rifiutato; `code` accetta solo due lettere e quattro cifre (`B-014`)           |
| `DELETE /pilot-timings/:id`   | Toglie un caso del percorso abituale                                                                                                          |
| `GET /reports/pilot/register` | Admin. CSV per mese chiuso, sportello e percorso (casi, mediana, quartili, quota): mai un caso. `from` e `to` mesi interi, `office` rifiutato |

Alla chiusura la riga diventa definitiva: `worked` se la pratica è stata segnata pronta o la domanda
ha una risposta, altrimenti `interrupted`, fuori dalle mediane. Una pratica chiusa senza tempo ha
comunque la sua riga: è così che il rapporto conta quelle mancanti. Quando il mese è nel rapporto ogni
modifica risponde 409 e una riapertura non lo tocca. Le scritture non entrano nel
registro attività ([perché](research/tempi-lavoro.md)); accensione e spegnimento sì.

## Rapporto del pilota

`GET /api/reports/pilot?from=2027-01-01&to=2027-03-31&office=<id>&format=json`
richiede una sessione **admin attiva del CAF**. `from` e `to` delimitano **mesi interi** in
**Europe/Rome** (`from` il primo del mese, `to` l'ultimo), al massimo dodici: con date libere due
rapporti sottratti darebbero i casi di un giorno ([perché](research/tempi-lavoro.md)).
`office` è facoltativo e indica l'ID, non lo slug. Uno sportello inesistente o di
un altro CAF restituisce 404; operatore ordinario 403, sessione assente/scaduta 401,
periodo/formato/parametri non validi 400. Le chiavi query sconosciute sono rifiutate.

`format=json` (default), `csv` o `pdf` esportano lo stesso rapporto, con
`Content-Disposition: attachment` e `Cache-Control: private, no-store`. CSV UTF-8
con BOM, righe CRLF e neutralizzazione delle formule condivisa con il registro
attività: anche nomi di sportello preceduti da spazi/controlli e `=`, `+`, `-`, `@`
sono resi testo. Il CSV è in forma lunga: sezione, sportello, percorso del campo,
valore; conserva anche metodo, campioni e motivi degli esiti. PDF A4 multipagina,
font Unicode locali, metodo incluso. Ogni esportazione riuscita, incluso JSON e
le richieste ripetute, registra `pilot_report.exported` senza ID pratica o dati
personali; dettagli `reportJson`, `reportCsv`, `reportPdf`. Letture ed evento sono
nella stessa transazione con snapshot coerente e controllo admin. Si applica il
limite export esistente: 20/minuto per operatore, 200/minuto per IP fidato.

### Contratto e denominatori

Nuovi schemi/tipi condivisi `PilotReportQuery`, `PilotReport`, `PilotReportGroup`,
`PilotThreshold`, `PilotCount` in `@avanti/contracts`. Sono necessari perché il
rapporto condivisibile applica soppressione e soglie che il DTO `Metrics` non
esprime; l'endpoint `/metrics` conserva il suo contratto. Nessuna migrazione o
nuova baseline inventata. Il rapporto versione 1 contiene:

| Campo                                  | Significato                                                                                                                           |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `generatedAt`, `period`                | Data di generazione, date locali, fuso, inizio UTC incluso, fine UTC esclusa, osservazione fino al minore fra fine e clock            |
| `baseline`                             | Minuti manuali nelle impostazioni attuali del CAF, etichetta della fonte; numerosità e completezza verificata non registrate (`null`) |
| `method`                               | Definizioni e limiti in italiano, identici nel PDF                                                                                    |
| `timings`                              | Registro dei tempi per percorso e sportello: campione, mediana, quartili, media, quota di chi aveva tutto, senza tempo, interrotte    |
| `total`, `offices[]`                   | Aggregati del CAF/sportelli selezionati, nessun dettaglio cittadino                                                                   |
| `starts`, `deliveries`, `deliveryRate` | Avvii nel periodo, loro primo invio entro fine periodo, quota e campione                                                              |
| `completeness`                         | Quota senza blocchi al primo invio sui valori conosciuti, conteggio completi, campione e valori mancanti                              |
| `integrations`                         | Richieste successive al primo invio entro il periodo e pratiche interessate, senza testo dei messaggi                                 |
| `byLanguage`, `byPractice`             | Conteggi avvii secondo lingua/tipo attualmente salvati; tipo `null` = non classificato                                                |
| `thresholds[]`                         | ID, obiettivo/unità, minimo campione, campione osservato/baseline, valore, esito e motivo                                             |

**Coorte:** tutte le pratiche create nel periodo, compresi abbandoni, chiusure e
pratiche non classificate. Consegne e tempi riguardano quella stessa coorte;
un avvio precedente con invio nel periodo è escluso. `submittedAt` è il **primo**
invio, quindi i reinvii non gonfiano la conversione. La fine del periodo è la
mezzanotte locale successiva a `to`; i giorni di cambio ora possono durare 23 o
25 ore. Periodi futuri/in corso mostrano quanto osservato, con conversione
`dati_insufficienti`. Retention e cancellazioni possono ridurre i dati conservati;
il rapporto non è un archivio immutabile degli avvii cancellati. Include tutti i
tipi, quindi non dimostra da solo il risultato della coorte ISEE ordinario.

**Completezza:** `firstSubmissionComplete` fotografa assenza di segnalazioni
bloccanti automatiche; i valori `null` sono dichiarati e non trattati come
incompleti. Non attesta completezza verificata al primo appuntamento.
**Tempi di calendario:** non ci sono. Il tempo di revisione è lavoro di una persona, e nessuno dei
due decideva una soglia.

**Soglie:** ≥5 minuti netti, +15 punti percentuali di completezza verificata,
≥70% consegne/avvii. Minimo operativo **50 casi per gruppo e 50 nel confronto**,
coerente con l'obiettivo di circa 50 casi per percorso del playbook, senza
significatività statistica garantita. Per conversione: almeno 50 avvii, periodo
concluso, celle pubblicabili, confronto esatto senza arrotondamento.
`outcome` è `raggiunta`, `non_raggiunta` o `dati_insufficienti`.
Le prime due usano `timings`: solo `isee_ordinario`, solo mesi chiusi (`timings.months`; il prossimo in `timings.next`),
almeno 50 casi in **entrambi** i percorsi. Minuti: mediana abituale meno mediana con Avanti, ≥5.
Completezza: differenza delle quote, confrontata su interi (0,75 − 0,60 in virgola mobile non è
0,15). Sotto il minimo `observed` è `null`. La baseline dichiarata non è mai sottratta.

**Riservatezza:** `PilotCount = number | "<5" | null`. Zero resta zero;
conteggi 1–4 diventano `"<5"`; `null` indica dato non misurato o soppressione
complementare. Il registro dei tempi segue una regola propria, per mese e sportello. In una
distribuzione con celle piccole, anche gli altri conteggi
positivi sono oscurati. Quote e tempi sono `null` con campioni sotto 5; quote
con numeratore/complemento piccolo sono oscurate. Campioni ripetuti e totali
ricostruibili sono oscurati insieme.
Per questo un totale può essere oscurato anche con molti casi. Il testo del
metodo spiega questa scelta; non pubblicare rapporti sovrapposti per tentare di
ricostruire celle. Non è una garanzia di anonimato contro query ripetute.

Esempio **sintetico, estratto** dal rapporto di un unico sportello, 50 avvii,
35 consegne, tutte senza blocchi; non è un risultato del pilota:

```json
{
  "version": 1,
  "baseline": {
    "manualMinutesPerCase": 30,
    "sample": null,
    "completeAtFirstAppointment": null,
    "label": "Baseline manuale dichiarata dal CAF nelle impostazioni attuali; campione e periodo non registrati"
  },
  "total": {
    "starts": 50,
    "deliveries": 35,
    "deliveryRate": {
      "label": "Primi invii della coorte / avvii",
      "value": 0.7,
      "sample": 50
    },
    "thresholds": [
      {
        "id": "delivery_rate",
        "target": 0.7,
        "unit": "ratio",
        "minimumSample": 50,
        "sample": 50,
        "baselineSample": null,
        "observed": 0.7,
        "outcome": "raggiunta",
        "reason": "Consegne della stessa coorte / avvii; confronto esatto con 70%. Risultato operativo, non prova causale."
      }
    ]
  }
}
```

Il JSON completo include sempre le tre soglie, i gruppi per sportello, il periodo,
i tempi con etichette/campioni, le distribuzioni e il metodo. L'estratto sopra non
sostituisce lo schema completo.

## Risposte rapide e promemoria al cittadino

I nuovi contratti in `@avanti/contracts` consentono alla console di gestire i testi del
CAF e le preferenze del cron senza duplicare validazione e limiti nel frontend.
`QuickReplyInput` contiene `title` (1–80 caratteri, una riga) e `text` (1–1.000 caratteri),
entrambi ripuliti dagli spazi ai bordi e validati con `SafeText`. I testi sono italiani;
`QuickReply` aggiunge `id` e `position` (0–49). `QuickReplyList` è un array ordinato,
lungo al massimo 50. Nessun `organizationId` viene accettato o restituito: il tenant
proviene dalla sessione.

| Endpoint                         | Permesso        | Corpo / risposta                                                               |
| -------------------------------- | --------------- | ------------------------------------------------------------------------------ |
| `GET /api/quick-replies`         | Operatore/admin | `QuickReplyList`                                                               |
| `POST /api/quick-replies`        | Admin           | `QuickReplyInput` → `QuickReply`, 201                                          |
| `PATCH /api/quick-replies/:id`   | Admin           | `UpdateQuickReplyRequest`: almeno uno tra `title`, `text` → `QuickReply`       |
| `DELETE /api/quick-replies/:id`  | Admin           | Nessun corpo → 204; compatta le posizioni                                      |
| `PUT /api/quick-replies/reorder` | Admin           | `ReorderQuickRepliesRequest`: `{ "ids": ["id-b", "id-a"] }` → `QuickReplyList` |

Il riordino richiede tutti e soli gli ID correnti del CAF, una volta ciascuno. Elenco
cambiato o ID estraneo: 409 `conflict`; duplicati/formato non valido: 400 `bad_request`.
Edit/delete di un ID estraneo: 404. Scritture di un operatore: 403. Il limite di 50
restituisce 409 anche con creazioni concorrenti. Le mutazioni sono serializzate per CAF
e registrano `quick_reply.created/updated/deleted/reordered`, senza titolo o testo
nel registro. Le risposte rapide sono incluse nell'export amministrativo del CAF.

Esempio creazione:

```http
POST /api/quick-replies
Content-Type: application/json

{"title":"Foto illeggibile","text":"Carica una nuova foto a fuoco e senza riflessi."}
```

Per usare una risposta, copia `text` nel `message` dell'endpoint esistente: il testo
resta modificabile e segue le stesse regole di traduzione/fallback delle integrazioni.
La semplice scelta non invia nulla.

```http
POST /api/cases/case-id/requests
Content-Type: application/json

{"expectedUpdatedAt":"2027-01-15T10:00:00.000Z","checklistItemIds":[],"message":"Carica una nuova foto a fuoco e senza riflessi."}
```

`OrganizationSettings` e `UpdateSettingsRequest` espongono `notifyCitizenReminders`
(booleano, default false) e `citizenReminderDays` (`CitizenReminderDays`: uno o due
interi tra 1 e 30, default `[3,4]`). Il primo intervallo decorre dalla richiesta;
il secondo dall'effettivo invio del primo promemoria. Per un solo promemoria usa `[3]`.
I PATCH conservano le preferenze omesse; lettura e modifica restano riservate agli admin.

```http
PATCH /api/settings
Content-Type: application/json

{"notifyCitizenReminders":true,"citizenReminderDays":[3,4]}
```

`GET /api/cron/maintenance`, con il consueto bearer `CRON_SECRET`, aggiunge
`queuedReminders` alla risposta. A ogni esecuzione accoda fino a 100 promemoria dovuti,
con invio tramite la stessa outbox cifrata e lo stesso dispatcher delle notifiche.
Il cron giornaliero può quindi inviarli al primo passaggio successivo alla scadenza;
non garantisce l'ora esatta. I retry seguono il runbook notifiche esistente.

Solo una nuova richiesta tramite `/cases/:id/requests` apre un ciclo; le pratiche già
in attesa al momento della migrazione e il semplice PATCH di stato non ricevono
promemoria retroattivi. L'attivazione considera anche richieste tracciate mentre la
preferenza era spenta. Non vengono accodate email senza indirizzo o con link scaduto.
Ogni risposta/modifica accettata del cittadino (testo, risposta intervista, upload,
abbinamento/eliminazione documento, lingua, invio fascicolo) chiude il ciclo anche
se lo stato resta `needs_citizen`. Letture e download non lo chiudono.
Un cambio di stato lo chiude; una nuova richiesta apre un nuovo ciclo indipendente.
Modifiche interne, assegnazioni e rigenerazione del link non riavviano il conteggio.

Prima dell'invio, anche dopo un retry, si ricontrollano ciclo, stato, lingua,
destinatario, scadenza e preferenze. Il lock del fascicolo resta acquisito durante
l'invio: una risposta o un cambio di stato già confermati impediscono l'invio.
Disattivazione e rimozione del secondo intervallo annullano le email ancora in coda;
un promemoria annullato o fallito non genera un nuovo tentativo logico.
Il secondo richiede il completamento del primo. Al massimo due promemoria accodati
per richiesta, anche dopo la pulizia delle ricevute outbox.

L'email è generica nelle otto lingue del cittadino: nessun link, nome, riferimento,
elenco documenti o contenuto della richiesta. Nel dossier `timeline` riporta
`citizen.reminder_sent`, etichetta «Promemoria inviato» e `at` per la data; lo stato
`sent` significa accettazione del provider, non consegna certificata. Il fallback locale
produce `citizen.reminder_simulated` («Invio promemoria simulato»). Nessun invio viene
annotato prima della conferma del dispatcher; il promemoria non modifica `updatedAt`
e non sposta la pratica in coda.

## Indicazioni dello sportello e ricevuta del primo invio

`OfficeInput`, `UpdateOfficeRequest` e `Office` aggiungono `bookingUrl` e
`citizenNote`. La modifica del contratto è necessaria per condividere con la UI le
indicazioni dello sportello e la preferenza della ricevuta. Il backend restituisce
sempre i nuovi campi, anche quando valgono `null`; nel DTO `Office` sono opzionali
per compatibilità con i consumatori precedenti.

Nome e città restano obbligatori alla creazione. L'indirizzo è ora omissibile
(default `""`, anche per cancellarlo); `phone`, `openingHours`, `bookingUrl` e
`citizenNote` sono omissibili o `null`. Un PATCH conserva ogni campo omesso,
compreso l'indirizzo. I limiti sono: indirizzo 200 caratteri su una riga, telefono
30 su una riga, orari 200 e nota 300 anche su più righe. Si applicano `SafeName` e
`SafeText` esistenti. Questi contenuti sono pubblici, inseriti dal CAF e non
tradotti automaticamente.

`bookingUrl` accetta al massimo 2048 caratteri dopo trim: URL assoluto con
prefisso `https://`, host valido, senza credenziali, spazi interni, controlli o
backslash. Nessun redirect o fetch server; HTTPS non certifica l'affidabilità
della destinazione. Il frontend deve identificare la destinazione esterna e
trattare tutti gli altri campi come testo, secondo [SECURITY.md](SECURITY.md).

```http
PATCH /api/offices/office-id
Content-Type: application/json

{
  "address": "Via Roma 10",
  "openingHours": "Lun–Ven 9–13; pomeriggio su appuntamento",
  "phone": "+39 06 123456",
  "bookingUrl": "https://prenota.example.test/sede",
  "citizenNote": "Porta gli originali dei documenti d'identità"
}
```

Solo l'admin del CAF proprietario può modificare questi campi; un altro CAF
riceve 404, un operatore senza ruolo admin 403. Lo slug e i QR restano invariati.
`GET /offices/:slug` e `CitizenCase.office` (anche nella risposta di
`POST /c/:token/submit` e nelle letture successive) restituiscono le stesse
indicazioni aggiornate. Nessuna prenotazione è creata da Avanti.

```http
PATCH /api/settings
Content-Type: application/json

{ "notifyCitizenSubmission": true }
```

`OrganizationSettings.notifyCitizenSubmission` è un booleano, **false per
default**, anche senza una riga `settings`. Un PATCH che lo omette lo conserva.
Se abilitato al primo invio e il contatto contiene un'email, la transazione di
submit accoda `citizen_submission`; dopo il commit si programma il dispatcher
esistente. Il corpo include soltanto riferimento, nome dello sportello e cosa
succede adesso in una delle otto lingue del cittadino. Non contiene URL, token,
tipo di pratica, nomi o note del cittadino, dati dei documenti, recapiti o note
libere dello sportello. La punteggiatura di indirizzi web/email nel nome dello
sportello è resa spazio per impedire gli autolink dei client email.

Esempio del corpo italiano:

```text
Riferimento della pratica: AV-2027-000123

Sportello: Roma Centro

Lo sportello controllerà il fascicolo. L'invio non prenota un appuntamento e non conclude la pratica. Apri la pagina della pratica che hai salvato per trovare le indicazioni dello sportello su prenotazione, orari e cosa portare. Se non trovi queste indicazioni, chiedi allo sportello come proseguire.
```

Un reinvio dopo un'integrazione o una riapertura non genera altre ricevute,
anche se la precedente è già stata eliminata dalla retention dell'outbox. Non
ci sono invii retroattivi abilitando l'opzione o aggiungendo un'email dopo il
primo invio. Richieste concorrenti producono un solo submit riuscito; la seconda
riceve 409 con il consueto `ApiError`. Senza email o con opzione spenta il submit
riesce senza accodare nulla. Un errore nell'accodamento annulla anche submit e
audit. Prima della consegna si ricontrollano preferenza del CAF, lingua,
contatto e scadenza: se cambiano, la ricevuta pendente è annullata. Retry,
simulazione locale e idempotenza del provider seguono l'outbox esistente.

## Riuso di nucleo e documenti tra pratiche

I contratti `ReuseCaseRequest`, `FamilySearchRequest`, `CheckDocumentReuseRequest`
e `EraseFamilyRequest` definiscono i nuovi endpoint operatore sotto `/api/cases`.
Esempi completi, semantica di visibilità, cancellazione dell'intero gruppo e
migrazione unica sono in [Riuso di nucleo e documenti](decisions/document-reuse.md).
La ricerca usa POST per evitare dati personali negli URL; il riuso richiede la
conferma dell'operatore e non avviene tra link indipendenti.

## Intervista come conversazione guidata

`GET /c/:token/conversation` e il campo `CitizenCase.conversation` restituiscono
`ConversationState`: `turns`, `proposals`, `ask` (1–2 domande localizzate), `progress`,
`complete`, `engine`. Senza AI viene chiesta una domanda alla volta dal catalogo.
`complete` dipende dalle risposte confermate e dalle condizioni del core, mai dal modello.

`POST /c/:token/conversation` accetta `{ "text": "Siamo in quattro e viviamo in affitto" }`
(1–1000 caratteri, `SafeText`). Una richiesta esegue un solo `interview.converse` di livello
`fast`; retry e fallback restano responsabilità del runtime. Il modello riceve domande aperte
in ordine, `ask_next` scelto dal server, risposte confermate e gli ultimi 8 turni come dati
non fidati. Il server scarta proposte fuori schema o per domande nascoste/già risposte,
controlla le citazioni sui messaggi del cittadino e abbassa a massimo 0,3 la confidenza senza
riscontro. Tutte le proposte richiedono conferma, qualunque sia la confidenza.

Esempio di proposta (gli ID reali sono opachi):

```json
{
  "id": "proposal-1",
  "questionId": "household_count",
  "questionText": "Quante persone fanno parte del tuo nucleo familiare?",
  "value": 4,
  "display": "4",
  "evidence": "Siamo in quattro",
  "confidence": 0.95
}
```

`POST /c/:token/conversation/confirm` accetta conferme parziali e correzioni:

```json
{
  "accept": [{ "proposalId": "proposal-1", "value": 3 }],
  "reject": ["proposal-2"]
}
```

Il valore omesso accetta quello proposto. L'intera richiesta è atomica: un valore non valido
causa 400 senza modificare risposte, proposte o messaggi; ID duplicati danno 400, ID scaduti
o appartenenti a un'altra pratica danno 409. Il rifiuto rimuove la proposta e lascia aperta
la domanda. La conferma usa la stessa validazione, gli stessi eventi `answer.updated` e lo
stesso ricalcolo della checklist di `turn:answer`. Le risposte con pulsanti/editor passano
ancora da `/turn` e sono registrate come turni del cittadino leggibili.

Il primo racconto usa ancora `turn:text` e `intake.understand`: classifica la pratica, ma
le informazioni estratte diventano proposte, senza entrare automaticamente nelle risposte.
Il racconto intero è usato come citazione iniziale, con confidenza limitata a 0,7.
Per correggere una risposta già confermata, inviare prima `turn:edit` con `questionId`;
la domanda riaperta può ricevere una nuova proposta. I componenti confermati vengono
conservati durante la correzione del numero di persone; se il numero non coincide con
l'elenco, l'editor dei componenti resta aperto. Nomi nuovi senza riscontro sono scartati;
gli ID nuovi dei componenti sono assegnati dal server alla conferma.

Messaggi liberi (`conversation` e `turn:text`) e conferme condividono il limite di 60/ora
per capability; i pulsanti rapidi mantengono il limite esistente di 400/ora e 60/minuto.
429 include `Retry-After` e messaggio localizzato. Il limite di lunghezza è localizzato.
Le mutazioni richiedono pratica modificabile e link corrente anche dopo l'attesa AI:
un turno divenuto obsoleto durante un'altra modifica restituisce 409 senza salvare messaggi.

I turni sono righe di `messages` con `kind` e `questionId`; l'ordine resta stabile anche
con clock uguali. Proposte e motore sono nella pratica (migrazione `0016_interview_conversation`).
Il fascicolo operatore espone anche `conversation` con i metadati dei turni e mantiene `messages`; l'export JSON del CAF include messaggi,
metadati e proposte pendenti. La cancellazione della pratica e la retention eliminano anche
questi dati. I log e gli eventi contengono solo conteggi e metadati, mai il testo del dialogo.

### Assistente del cittadino, voce e controllo dei documenti

Gli endpoint seguenti usano la capability della pratica e gli stessi controlli Origin
(CSRF) delle altre scritture cittadino. Non richiedono una sessione operatore.

| Metodo e percorso                       | Input                                                 | Risultato                                               |
| --------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------- |
| `POST /api/c/:token/assistant`          | `AssistantAsk`                                        | `AssistantReply`                                        |
| `GET /api/c/:token/assistant`           | —                                                     | `{ messages: AssistantTurn[], remainingToday: number }` |
| `POST /api/c/:token/assistant/ask-desk` | `{ message: string }`, 1–600 caratteri                | `201 { ok: true }`                                      |
| `POST /api/c/:token/transcribe`         | multipart: un `file` audio, `language` nelle 8 lingue | `{ text, language, engine }`                            |
| `POST /api/c/:token/documents/:id/keep` | nessun campo                                          | `CitizenCase` aggiornato                                |

Esempio richiesta assistente:

```json
{ "message": "Perché me lo chiedi?", "focus": { "questionId": "household_count" } }
```

Esempio risposta (id, testo e data dipendono dalla pratica):

```json
{
  "id": "turn-id",
  "reply": "Lo sportello verifica chi fa parte del nucleo familiare.",
  "intent": "answer",
  "action": "explain_question",
  "sources": [{ "id": "question:household_count", "title": "Quante persone?" }],
  "engine": "heuristic",
  "createdAt": "2027-01-05T10:00:00.001Z"
}
```

`intent`: `answer | needs_operator | off_topic | manipulation | emergency`.
`action`: `none | explain_question | open_documents | ask_desk`.
`AssistantTurn`: `{ id, role: citizen|assistant, text, intent?, action?, sources?, createdAt }`.
La storia inviata dal client viene ignorata. Soltanto gli ultimi 12 turni server entrano
nel prompt, come contenuto non fidato. Le fonti sono id del contesto server con il loro titolo.
Il focus domanda è accettato soltanto per la domanda attuale; un id sconosciuto non aggiunge dati.
I suggerimenti dei documenti provengono dalla checklist della pratica, nella lingua corrente.

Limiti persistenti per pratica: assistente 30/ora e 80/24 ore, domanda allo sportello 5/24 ore,
trascrizione 20/ora. Sono finestre dalla prima richiesta, come gli altri limiti cittadino.
La rigenerazione del link non azzera questi contatori. Il tetto IP per ciascuna operazione
è quello dei turni cittadino (1.500/minuto, 15.000/ora). Risposta `429` con `Retry-After`.
`remainingToday` indica il residuo della finestra di 24 ore, non il residuo orario.

Audio: webm, ogg, mp4/m4a, wav; massimo 2 MiB e 60 secondi verificati dai byte e dai
pacchetti audio, senza fidarsi del MIME o della durata del client. Solo una traccia audio,
nessun video. File vuoti, illeggibili o di durata non determinabile: `400 bad_request`.
Audio solo in memoria per la richiesta, mai nello storage o nella storia. La trascrizione
non invia un messaggio: il client la mostra modificabile e il cittadino decide se inviarla.
Senza provider, budget o trascrizione utilizzabile: `503 transcription_unavailable`,
con messaggio localizzato; il client può nascondere il microfono. Il modello audio è
`AI_MODEL_AUDIO` (default `google/gemini-3.5-flash-lite`); riserva `qwen/qwen3.8-omni-flash`.
Una trascrizione con lingua chiaramente diversa passa alla riserva, senza tradurre.

Ogni documento aggiunge:

```json
{
  "citizenCheck": {
    "status": "warning",
    "messages": ["Il documento richiede il controllo dello sportello."]
  },
  "citizenKeptAt": null
}
```

Gli stati sono `pending | ok | warning | problem`; i testi provengono dai codici fissi del
core, mai dalle osservazioni libere del modello. `ok` indica assenza di rilievi automatici,
non validità ufficiale. `keep` registra `citizenKeptAt` e un evento: non accetta il documento,
non rimuove rilievi e non cambia la decisione dell’operatore. Consentito solo durante
`intake` e `needs_citizen`, dopo la fine dell’analisi. Id di un’altra pratica: `404`.

Il fascicolo operatore aggiunge `assistantTurns` (sezione “Domande all’assistente”).
Le domande allo sportello sono messaggi cittadino distinti, con evento `citizen.question`;
`hasCitizenQuestion` nella coda segnala che il fascicolo contiene almeno una domanda.
L’indicatore è storico: non esiste ancora un comando di presa in carico della domanda.

## Copilota operatore

Tutti gli endpoint seguenti richiedono la sessione di un operatore attivo dello stesso
CAF della pratica. 401 senza accesso; 404 anche per ID di un altro CAF; input non valido
400; versione cambiata o analisi ancora in corso 409. POST protetti da Origin come le
altre mutazioni. `POST /ai/ask`: 60 tentativi/ora per operatore, 429 con `Retry-After`.
Rigenerazione e bozze condividono il limite traduzioni di 30/minuto; accettazioni e rifiuti
locali non consumano la quota delle domande normative. Le GET della stessa versione riusano la cache, anche dopo riavvio.

| Metodo / percorso relativo a `/api`              | Input                                                                                | Contratto condiviso                        |
| ------------------------------------------------ | ------------------------------------------------------------------------------------ | ------------------------------------------ |
| GET, POST `/cases/:id/ai/brief`                  | —; POST rigenera                                                                     | `DossierBrief`                             |
| GET `/cases/:id/ai/consistency`                  | —                                                                                    | `DossierConsistency` / `ConsistencyReport` |
| GET `/cases/:id/ai/dsu-prefill`                  | —                                                                                    | `DsuPrefill`                               |
| POST `/cases/:id/ai/dsu-prefill/:fieldId/accept` | —; fieldId URL encoded                                                               | `PrefillDecisionResponse`                  |
| POST `/cases/:id/ai/dsu-prefill/:fieldId/reject` | —                                                                                    | `PrefillDecisionResponse`                  |
| POST `/cases/:id/ai/request-draft`               | `{"checklistItemIds":["identity:m_demo"]}`                                           | `RequestDraftResponse`                     |
| POST `/ai/ask`                                   | `{"question":"Per ISEE 2027 quale anno dei redditi?","practiceId":"isee_ordinario"}` | `OperatorAskResponse` / `KnowledgeAnswer`  |
| POST `/cases/:id/ai/reply-draft`                 | `{"messageId":"messaggio-del-cittadino"}`                                            | `ReplyDraftResponse`                       |

Esempio di riepilogo (IDs illustrativi):

```json
{
  "situation": "ISEE ordinario. Nucleo dichiarato: 1 componenti.",
  "attention": [
    {
      "text": "Verificare l'anno del documento.",
      "evidence": [{ "kind": "document", "id": "doc_demo", "label": "Documento caricato" }]
    }
  ],
  "missing": ["identity:m_demo"],
  "nextStep": "ask_citizen",
  "nextStepReason": "Occorre acquisire i documenti mancanti o rifiutati.",
  "engine": "heuristic",
  "model": null,
  "generatedAt": "2027-01-15T12:00:00.000Z",
  "caseVersion": "2027-01-15T11:00:00.000Z"
}
```

Coerenza: `{"issues":[{"id":"document.wrong_year:doc_demo","severity":"blocker",
"text":"Verificare l'anno dei dati.","evidence":[{"kind":"document","id":"doc_demo",
"label":"Documento caricato"}],"checklistItemId":"account_balance:account_0_m_demo"}],
"engine":"heuristic","generatedAt":"2027-01-15T12:00:00.000Z",
"caseVersion":"2027-01-15T11:00:00.000Z"}`. I controlli deterministici restano presenti
anche quando il modello non segnala nulla.

Prefill: `fields` contiene per esempio `{"sectionId":"FC2:m_demo:account_0",
"fieldId":"FC2:m_demo:account_0:saldo_al_31_dicembre~impronta",
"label":"Saldo al 31 dicembre","value":1234.56,"documentId":"doc_demo","page":1,
"confidence":0.99,"note":"Saldo al 31 dicembre: 1.234,56 euro"}`, con i consueti
`engine/generatedAt/caseVersion`. Il fieldId è opaco: usare quello ricevuto, senza
ricostruirlo. L'accettazione risponde `{"fieldId":"…","decision":"accepted"}`; il
rifiuto usa `rejected`. Solo dopo accept il prospetto contiene `value:"1234,56"` e
fonte `{"kind":"document","documentId":"doc_demo","checklistItemId":"…",
"operatorConfirmed":true,"page":1}`. La nota dice «Documento, confermato da operatore».
Il confronto del documento e il controllo umano non sono sostituiti da questa conferma.

Bozza richiesta: `{"message":"Buongiorno, per completare la pratica…","engine":"heuristic"}`.
Bozza risposta: stessa forma più `citations: []` o citazioni dei chunk usati. Nessuna
bozza è salvata nella chat o inviata. L'operatore la edita e usa l'invio già esistente.

Domande normative: `{"answer":"[kb:…] estratto della ricerca…","coverage":"partial",
"citations":[{"id":"kb:…","title":"ISEE ordinario 2027 — Versione e anni",
"source":"Ministero del Lavoro, documentazione ISEE","url":"https://lavoro.gov.it/strumenti-e-servizi/isee/pagine/default"}],
"engine":"heuristic"}`. Senza AI si restituiscono estratti, senza sintesi. Fuori base:
`coverage:"none"`, nessuna citazione. Gli ID citati dall'AI devono appartenere ai chunk
recuperati; il server risolve titolo, fonte e URL, non li accetta dal modello.

`CaseListItem` aggiunge `aiAttention: number|null` e
`aiPriority: "quick_review"|"attention"|"citizen_question"|null`.
Filtro: `GET /cases?ai=attention` (anche gli altri due valori). La lettura del dossier
marca i messaggi cittadino come letti. Il conteggio dell'ultima analisi può essere di
una versione precedente; `quick_review` richiede invece analisi della versione corrente.

`GET/PATCH /settings`: `aiCopilot` e `aiCitizenAssistant`, default true;
il budget AI è della piattaforma e non compare nelle impostazioni; un PATCH con
`aiMonthlyBudgetEur` lo ignora. Un PATCH omesso non resetta gli interruttori. La vista cittadino espone `aiCitizenAssistant`, senza budget.
Impostazione off o budget esaurito: `engine:"heuristic"`, nessuna nuova chiamata.

## Pratica quasi pronta — pilota backend

Contratti: `NearReady`, `NearReadyMode`, `NearReadyReason`, `NearReadyField`,
`NearReadyVersionRequest`, `NearReadyBlindRequest`, `NearReadyDecisionRequest`,
`NearReadyFinalRequest`, `NearReadyPilotResponse` da `@avanti/contracts`.
Sono additivi: il cittadino continua a usare il flusso esistente.

| Endpoint                                        | Risposta / effetto                                                              |
| ----------------------------------------------- | ------------------------------------------------------------------------------- |
| `GET /api/cases/:id`                            | `CaseDossier.nearReady`, null se mai valutata; prima lettura avvia il controllo |
| `POST /api/cases/:id/near-ready/evaluate`       | `NearReady`; ricalcolo esplicito («Ricontrolla») con `expectedUpdatedAt`        |
| `POST /api/cases/:id/near-ready/blind-review`   | `NearReady`, dopo giudizio cieco personale immutabile                           |
| `POST /api/cases/:id/near-ready/decision`       | `NearReady`; accetta percorso rapido o scarta con motivo                        |
| `POST /api/cases/:id/near-ready/final-decision` | `NearReady` se registra esito/errore critico, altrimenti sempre `409`           |
| `GET /api/cases?ai=near_ready`                  | Coda filtrata prima della paginazione; `priorityCounts.near_ready`              |
| `GET /api/reports/near-ready`                   | `NearReadyPilotResponse`, solo admin e solo CAF della sessione                  |

Tutte le POST richiedono sessione operatore, origine valida e versione ISO corrente.
`expectedUpdatedAt` resta la versione di concorrenza della pratica. La valutazione invece
giudica la versione del contenuto (`cases.content_version`, vedi `DATA_MODEL.md`): presa in
carico, revisione delle voci, note, assegnatario, richiesta di integrazione e apertura non
la cambiano; risposte, nucleo, documenti, invio del cittadino, nuove incongruenze AI e
modifiche della politica del CAF sì.
`evaluationId` identifica esattamente il suggerimento su cui agire. Una decisione concorrente,
un vecchio risultato o una modifica nel frattempo danno `409 conflict` nel formato `ApiError`.
I motivi codificati di esclusione sono l’enum `NearReadyReason`; il testo italiano è fornito
in `exclusions[].text`, senza valori fiscali. Non usare `eligible` come stato ufficiale.

Impostazioni admin, con default ombra e soglie per campo (mai medie):

```http
PATCH /api/settings
Content-Type: application/json

{"nearReadyMode":"visible","nearReadyCriticalThreshold":0.98,"nearReadyOtherThreshold":0.95}
```

`nearReadyMode`: `off | shadow | visible`. `nearReadySuspendedAt` è di sola lettura.
Cambiare queste impostazioni invalida le versioni dei fascicoli aperti: rileggerle prima
di inviare decisioni. Un errore critico confermato da un admin sospende il CAF e riporta
la modalità in ombra. Impostare di nuovo visible non aggira la sospensione.

Esempio di oggetto nel fascicolo (ID e date dimostrativi):

```json
{
  "nearReady": {
    "evaluationId": "evaluation-1",
    "state": "suggested",
    "result": "eligible",
    "caseVersion": "2027-01-15T12:00:00.000Z",
    "evaluatedVersion": "2027-01-15T12:00:00.000Z",
    "checkedAt": "2027-01-15T12:00:10.000Z",
    "mode": "visible",
    "rulesVersion": "isee-pilot.1",
    "conditionsMet": ["Intervista conclusa con risposte confermate"],
    "criticalFields": [
      {
        "fieldId": "doc-1:identity",
        "label": "Identità del componente",
        "critical": true,
        "source": "ai",
        "documentId": "doc-1",
        "page": 1,
        "answerId": null,
        "confidence": 0.99
      }
    ],
    "visualChecks": ["Controllare identità e composizione del nucleo sui documenti originali."],
    "reviewOrder": [],
    "exclusions": [],
    "blindReviewRequired": false
  }
}
```

Gli stati sono `suggested | not_eligible | withdrawn | accepted | dismissed | shadow`.
`caseVersion` è la versione attuale del contenuto (può differire da `updatedAt` del
fascicolo dopo il lavoro dell'operatore); `evaluatedVersion` resta quella controllata.
Se differiscono, o lo stato è `withdrawn`, la valutazione è superata.
`source` distingue `ai | manual | answer`: provenienza documentale con pagina per AI,
oppure `answerId` per risposta confermata; la verifica manuale può non avere pagina.
Il backend non inserisce nel segnale nomi, CF o importi letti. I documenti originali
restano negli endpoint protetti esistenti. In accepted, `reviewOrder` contiene ID documento
e il fascicolo restituisce documenti/checklist nell’ordine di controllo rapido.

In shadow, prima del giudizio personale, il payload è sempre `state: shadow`,
`result: null`, `evaluationId: null`, `conditionsMet: []`, `criticalFields: []`,
`exclusions: []`, `blindReviewRequired: true`, anche per i non selezionati.
Non mostrare quindi il suggerimento né dedurlo dagli altri campi. Se il contenuto è
cambiato dopo la valutazione, il payload cieco diventa `state: withdrawn`,
`blindReviewRequired: false`, `exclusions: [stale_version]`, sempre senza risultato:
il giudizio cieco su quella valutazione darebbe 409. «Ricontrolla» chiama `evaluate`,
con gli stessi limiti di frequenza e budget AI, e la nuova versione torna a chiedere
il giudizio cieco. `GET /cases/:id` non rivaluta da sé una versione superata. Ogni operatore
registra il proprio giudizio prima della rivelazione:

```http
POST /api/cases/case-1/near-ready/blind-review
Content-Type: application/json

{"expectedUpdatedAt":"2027-01-15T12:00:00.000Z","ready":false,"reason":"identity"}
```

La risposta rivela il risultato soltanto all’operatore che ha risposto. Un secondo
operatore resta cieco; un giudizio già registrato o successivo a una visualizzazione
non può essere riscritto. Nessun badge/filtro near_ready in shadow.

Accettazione e scarto (solo visible, nessun cambio automatico a pronta):

```json
{
  "expectedUpdatedAt": "2027-01-15T12:00:00.000Z",
  "evaluationId": "evaluation-1",
  "decision": "accept"
}
```

```json
{
  "expectedUpdatedAt": "2027-01-15T12:00:00.000Z",
  "evaluationId": "evaluation-1",
  "decision": "dismiss",
  "reason": "document_match",
  "note": "Ricontrollare l’abbinamento"
}
```

Motivi: `identity | household | document_match | year | amount | other`.
La nota è facoltativa (1000 caratteri), protetta nel dato applicativo e mai copiata
negli eventi o nei log. Una nuova risposta, un documento, un reinvio del cittadino, una
nuova incongruenza AI o una modifica della politica ritira immediatamente suggerimento e
accettazione. Il lavoro dell'operatore (inizio revisione, verifica o rifiuto delle voci,
note, integrazione richiesta) no: l'accettazione resta valida fino all'esito finale.
La conferma finale continua a passare da `PATCH /api/cases/:id` con `status: ready` e
le verifiche ordinarie; quell’azione registra automaticamente l’esito positivo del pilota.

Per il rifiuto finale o una successiva conferma di errore critico:

```http
POST /api/cases/case-1/near-ready/final-decision
Content-Type: application/json

{"expectedUpdatedAt":"2027-01-15T12:00:00.000Z","ready":false,"reason":"identity","criticalError":"identity"}
```

`criticalError`: `identity | household | year | missing_document`; richiede admin.
L’endpoint non cambia lo stato ufficiale. `ready: true` è ammesso solo se lo stato
è già ready. La decisione finale etichetta soltanto la valutazione della versione di
contenuto corrente; la prima decisione di quella valutazione resta immutabile, salvo
l'esito automatico della richiesta di integrazione. `POST /cases/:id/requests` con almeno una
voce obbligatoria registra `final_decision` `ready: false`, motivo `integration_requested`,
sulla valutazione idonea del contenuto corrente (suggerita, accettata, scartata o in ombra),
senza errore critico e senza togliere il giudizio cieco. È provvisorio: un esito esplicito
sullo stesso contenuto (`PATCH status: ready` dopo il ritiro della richiesta, oppure
«non era pronta» con motivo o errore critico) lo sostituisce.
Il passaggio `PATCH status: ready` registra la conferma su quella valutazione nella stessa
transazione, anche dopo presa in carico e verifica delle voci. Le versioni precedenti non
ereditano l’esito. L'endpoint non risponde mai 200 senza registrare: `409 conflict` se il
contenuto è cambiato dopo la valutazione (invito a ricontrollare), se l'esito è già
registrato e non c'è un nuovo errore critico, o se `criticalError` riguarda una valutazione
non selezionata. Un errore critico marca solo la valutazione selezionata della versione
giudicata e sospende il suggerimento per il CAF.

La coda restituisce `aiPriority: near_ready` e `nearReadyBadge: true` soltanto per segnali
correnti in visible, senza sospensione. Domande cittadino e attenzione hanno precedenza.
`priorityCounts.near_ready` conta l’intero insieme dei filtri correnti (e dello stato),
prima di cursore/paginazione e indipendentemente dal filtro `ai`; `counts` mantiene
la semantica esistente per stato.

Il report admin include `total` e `groups` per lingua/modalità di lettura
(`ai | manual | mixed | heuristic | unavailable`): `precision`, `falseNearReady`,
`criticalErrors`, `selectionRate`, `missedOpportunities`, `suggestedReview` e
`ordinaryReview` con `medianMinutes`/`p95Minutes` e conteggio dei tempi disponibili.
Campi additivi in ogni `NearReadyPilotGroup`, inclusa `calibration`:

- `unjudged`: numero di valutazioni senza verità sulla propria versione, selezionate e non.
- `disagreements`: numero di valutazioni con giudizi discordanti sulla stessa versione,
  contato una volta anche con più revisori.

La verità è il giudizio cieco sulla versione valutata; se assente, la prima decisione
finale registrata mentre quella versione era ancora corrente. Un esito di una versione
successiva, incluso lo storico scritto prima di questa correzione, viene ignorato.
Senza giudizio valido la valutazione è non giudicabile: resta in `evaluated`, `selected`
e `selectionRate`, esclusa da `reviewedSelected`, `falseNearReady`, precisione e opportunità mancate/richiamo.
In caso di conflitto fra cieco e finale, o fra revisori ciechi della stessa versione,
prevale «non pronta» e aumenta `disagreements`. Un errore critico sulla versione valutata di
una valutazione selezionata è sempre un fallimento, anche senza altri giudizi; quelli
registrati su un altro contenuto (incluso lo storico precedente alla migrazione 0026) o su
valutazioni non selezionate non la etichettano.
`missedOpportunities` conta solo non selezionati giudicati pronti senza errore critico.
`precisionInterval` è null senza revisioni, altrimenti contiene `lower`, `upper`
(intervallo esatto bilaterale 95%) e `oneSidedLower95` per il criterio di attivazione.
La coorte mantiene la prima valutazione attiva per caso; non si eliminano i ritiri.
Il denominatore della precisione comprende solo i selezionati giudicabili.
Le durate provengono solo dalla decisione finale sulla versione valutata; un cieco senza
quel tempo rimane non misurato. Le durate non misurate restano null, non zero. `synthetic: true` identifica il CAF demo.
`calibration` e `calibrationProfile` separano il campione del profilo AI, regole e soglie correnti: cambiare versione riapre la calibrazione, senza sommare i risultati precedenti. Il CAF demo non supera mai la calibrazione.
`calibrationPassed` è una misura del protocollo, non un’autorizzazione automatica al rilascio.

Demo: `demo-case-2` dopo `pnpm db:seed`. Con visible e letture/confronto AI validi può
risultare suggested; senza provider restituisce not_eligible con `ai_unavailable`.
`POST .../evaluate` con la versione corrente permette una nuova prova dopo aver configurato
l’AI; se già valutata apre una nuova versione e conserva l’audit precedente.

I controlli scadono alla successiva mezzanotte di Roma: prima di riutilizzare il segnale serve un ricalcolo; un vecchio controllo non resta valido quando scadenze o annualità cambiano.

## Campagna rinnovi ISEE

Contratti condivisi: `RenewalsQuery`, `RenewalsResponse`, `CreateRenewalsRequest`,
`CreateRenewalsResponse`, `RenewalItem`, `RenewalStatus`, `RenewalConsentRequest`.
Solo sessioni operatore/admin attive e complete (password/MFA come per creazione
pratica), sempre nel CAF autenticato. GET e POST rispondono con
`Cache-Control: private, no-store`. Nessun endpoint trasmette DSU a INPS.

### Elenco e avanzamento

`GET /api/renewals?year=2028&status=not_invited&limit=25`

- `year`: intero 2021–2100, anno della nuova pratica; non anno dei redditi.
- `status`: `not_invited` (default), `invited`, `started`, `submitted`, `all`.
- `limit`: 1–50, default 25. `after`: ultimo `sourceCaseId` restituito in
  `nextAfter`; ordinamento crescente per ID. Conservare anno e filtro durante
  la paginazione; `nextAfter:null` indica fine elenco.
- Sorgenti: fascicoli `isee_ordinario`, `status=ready|submitted`, anno pratica
  precedente, ancora entro retention, oppure promemoria minimi attivi dell'anno precedente. L'anno viene da `answers.practice_year`,
  con il default 2027 del catalogo per i record precedenti. Non si usa l'anno di upload.
- Il default esclude sorgenti con una pratica ISEE già collegata per l'anno richiesto,
  compreso il riuso ordinario. Gli altri filtri consentono di seguirne l'avanzamento.
  `counts` riguarda l'intera coorte eleggibile, prima di filtro e paginazione.

```json
{
  "year": 2028,
  "items": [
    {
      "sourceCaseId": "source-id",
      "sourceKind": "case",
      "reminderExpiresAt": null,
      "renewalContactConsent": true,
      "householdConfirmationRequired": true,
      "reference": "AV-2027-000001",
      "citizenName": "Persona Esempio",
      "householdCount": 3,
      "documents": { "valid": 2, "toUpdate": 4, "toVerify": 1 },
      "status": "not_invited",
      "renewalCaseId": null,
      "lastInvitedAt": null
    }
  ],
  "counts": { "not_invited": 1, "invited": 0, "started": 0, "submitted": 0 },
  "nextAfter": null
}
```

`citizenName` usa il contatto, come la coda; può essere null. I conteggi documentali
usano gli stessi controlli di eleggibilità del riuso e la valutazione per il nuovo
anno: `valid` compatibile, `toUpdate` scaduto/annuale non compatibile, `toVerify`
incerto. Non sono verifiche ufficiali e non comprendono file ancora in analisi.
Gli scaduti restano conservati nel fascicolo con la richiesta di aggiornamento.

Stati: `not_invited` nessun rinnovo collegato; `invited` link emesso ma nucleo ancora
da confermare; `started` nucleo confermato dal cittadino; `submitted` almeno un invio
cittadino registrato, anche se poi chieste integrazioni. Un fascicolo creato prima
tramite riuso ordinario è già `started` o `submitted`, senza trasformazione retroattiva.
`lastInvitedAt` è l'emissione/rigenerazione del link, non una ricevuta di consegna email.
Una sorgente cancellata per retention può restare come `sourceKind:"reminder"` con
lo stesso `sourceCaseId`, conteggi documentali tutti zero e `reminderExpiresAt` ISO.
Non apre un fascicolo sorgente: la UI deve consentire revoca/cancellazione dal suo ID.
Scadenza o revoca la rimuovono dalla campagna; il rinnovo resta autonomo nella coda.

### Creazione in lotto e link mostrati una volta

`POST /api/renewals`, HTTP 200 sia alla prima chiamata sia nei retry:

```json
{ "sourceCaseIds": ["source-id"], "year": 2028 }
```

```json
{
  "year": 2028,
  "items": [
    {
      "sourceCaseId": "source-id",
      "caseId": "renewal-id",
      "reference": "AV-2028-000001",
      "status": "invited",
      "created": true,
      "citizenLink": "http://localhost:3400/pratica/TOKEN",
      "invitation": "queued"
    }
  ]
}
```

Da 1 a 50 ID distinti, lotto atomico, risultati nello stesso ordine della richiesta.
La nuova pratica usa sede e lingua della sorgente. Copia nucleo e documenti eleggibili,
con verifiche indipendenti, e solo i contatti/preferenza rinnovi; non copia risposte
economiche, note, messaggi, revisioni o autorizzazioni documentali degli altri componenti.
Il CF non è necessario: si tratta di un collegamento esplicito all'ID sorgente.

Un retry restituisce lo stesso `caseId`, `created:false`, `citizenLink:null`,
`invitation:"existing"`. Non riproduce il segreto e non accoda un'altra email.
`regenerateLinks:true` ruota esplicitamente il token del rinnovo ancora in intervista
(`intake|needs_citizen`, senza primo invio) e restituisce un nuovo link; il precedente
smette di funzionare. Può recuperare un link scaduto, mai un caso oltre retention.
Non rigenera dalla campagna i fascicoli preesistenti di riuso ordinario: usare la
normale gestione del loro link. Il lotto viene annullato se una rigenerazione non è ammessa.

`invitation`: `queued` accodata nell'outbox AES-GCM, `disabled` preferenza CAF spenta,
`no_email`, `no_consent`, `rate_limited` limite destinatario raggiunto, `existing` retry
senza rigenerazione. Il link è disponibile una sola volta anche senza email.
`queued` non significa consegnata: valgono retry, simulazione locale e retention
outbox esistenti. L'email è nella lingua della sorgente e contiene il link personale
solo nell'envelope cifrato. Il dispatcher ricontrolla consenso, preferenza, lingua,
email, scadenza, stato e hash del token: non invia un link sostituito.

### Conferma cittadino e consenso

`GET /api/c/:token` aggiunge a `CitizenCase`:

```json
{
  "renewal": {
    "year": 2028,
    "previousYear": 2027,
    "householdConfirmationRequired": true,
    "householdConfirmedAt": null,
    "notice": "Stai preparando il rinnovo ISEE 2028 dalla pratica 2027. Conferma il nucleo attuale e rispondi alle domande del nuovo anno."
  },
  "renewalContactConsent": true,
  "nextQuestion": {
    "id": "members",
    "kind": "members",
    "required": true,
    "prompt": "Il tuo nucleo familiare è ancora questo?",
    "help": "Questi sono i componenti dell'anno scorso. Conferma l'elenco, togli chi non fa più parte del nucleo e aggiungi le nuove persone.",
    "min": 1,
    "max": 20,
    "section": "Nucleo familiare"
  }
}
```

Per pratiche non di rinnovo `renewal:null`. La UI mostra i componenti di `household`
con il controllo `members` esistente, preserva gli ID delle stesse persone, omette
chi è uscito e omette l'ID dei nuovi membri. Conferma mediante il turno esistente:

```http
POST /api/c/:token/turn
```

```json
{
  "type": "answer",
  "questionId": "members",
  "value": [
    {
      "id": "person-id",
      "role": "richiedente",
      "firstName": "Persona",
      "lastName": "Esempio",
      "birthYear": 1980
    }
  ]
}
```

Risponde con `IntakeTurnResponse`. Il backend blocca salti, risposte alle domande
successive e invio finché il nucleo non è confermato; supporta anche la conferma
esplicita della proposta `members` con `/conversation/confirm`. Il rinnovo resta
ISEE ordinario. Dopo la conferma, tutte le domande obbligatorie del catalogo corrente
sono applicate al nucleo aggiornato. Non trattare la sola apertura GET come `started`.
Testi di conferma, avviso e invito disponibili in it/en/fr/es/ro/uk/ar/bn; usare il
normale layout RTL per l'arabo. I documenti degli altri membri sono solo operatore,
anche se la sorgente li mostrava al cittadino; letture, modifiche e download lo rispettano.

La nuova preferenza CAF `notifyCitizenRenewals` è false per default, leggibile via
`GET /api/settings`, modificabile dall'admin con
`PATCH /api/settings {"notifyCitizenRenewals":true}`. I contatti preesistenti non hanno
consenso ai rinnovi: nessun backfill. `SubmitCaseRequest` accetta il nuovo boolean
opzionale `renewalContactConsent` accanto a `contact` e `confirmed`; ometterlo conserva
la preferenza. Il consenso può anche essere aggiornato con un link attivo, incluso
un fascicolo già inviato:

```http
PUT /api/c/:token/renewal-consent
```

```json
{ "consented": true }
```

Risposta `{ "consented": true }`. `false` revoca anche le copie della preferenza nei
fascicoli dello stesso gruppo famiglia nel CAF. L'accettazione abilita soltanto il
fascicolo corrente e i suoi futuri rinnovi. Nessuna accodatura retroattiva automatica.
L'operatore non può impostare questo consenso creando una pratica.

Limiti persistenti: POST campagna 5/minuto e 20/ora per operatore (IP fidato 50/minuto,
200/ora); GET 60/minuto per operatore (IP 600/minuto); inviti email 2/24 ore per
indirizzo canonico, condivisi tra CAF e pratiche. Il limite consenso usa i turni
cittadino esistenti. Errori nel formato `ApiError`: 400 input invalido, 401/403 accesso,
404 sorgente estranea/assente/oltre retention, 409 sorgente o rigenerazione non ammessa,
410 link cittadino scaduto, 429 con `Retry-After`. Dopo sostituzione del token il vecchio
link è 404 perché non esiste più il suo hash. Audit: `renewals.listed`, `renewal.created`,
`renewal.link_regenerated`, `renewal.invitation_queued`, `renewal.household_confirmed`,
`renewal.consent_updated`; solo ID tecnici, anno, conteggi e booleani.

Fonti e limiti annuali: [ricerca](research/isee-renewals.md).
Scelte, migrazione e verifiche: [decisione rinnovi](decisions/renewals.md).

### Retention minima e revoca CAF dei rinnovi

`RenewalItem` aggiunge `sourceKind:"case"|"reminder"`, `reminderExpiresAt:string|null`,
`renewalContactConsent:boolean`, `householdConfirmationRequired:boolean` (true prima della creazione o della conferma
del nucleo del rinnovo corrente). Per i promemoria `documents` ha sempre
`valid=toUpdate=toVerify=0`; POST campagna usa gli stessi `sourceCaseIds`, senza file,
risposte economiche o note. Esempio: ISEE 2027, promemoria fino a fine 31 marzo 2028
Roma (`2028-03-31T22:00:00Z`, escluso). GET/POST escludono scaduti anche prima del cron.

`CitizenCase` aggiunge campi opzionali: `renewalContactConsentAt:string|null`,
`renewalContactConsentVersion:string|null` (prova salvata) e
`renewalConsentVersion:string` (versione corrente per la lingua). La versione è
`isee-renewal-email:<lingua>:1`, associata nel core a checkbox e hint immutabili.
Submit con boolean esplicito e PUT consenso salvano data/versione; omissione nel
submit conserva la preferenza. Il testo integrale non è salvato in DB/audit.

Canali operatore/admin attivo, su richiesta del cittadino:

```http
PUT /api/cases/:id/renewal-consent
PUT /api/renewals/:id/renewal-consent
Content-Type: application/json

{ "consented": false }
```

Le due route sono equivalenti: `id` è fascicolo corrente oppure `sourceCaseId`
della campagna, incluso un promemoria dopo retention. Risposta 200
`{"consented":false}`. Schema strict `RevokeRenewalConsentRequest`: `true` o campi
extra → 400; nessun consenso concesso dall'operatore. 401/403 accesso, 404 altra
organizzazione o sorgente assente, 429 quota operatore link (con `Retry-After`).
Revoca atomica nel gruppo del CAF: promemoria cancellati immediatamente, consenso
rimosso dai fascicoli collegati, data revoca e audit senza dati personali. Il dispatcher
annulla gli inviti pendenti non più autorizzati al successivo controllo.

`PUT /api/c/:token/renewal-consent` rimane il canale cittadino. **Solo `false`** è
accettato anche a link scaduto/chiuso o dopo retention, grazie all'hash conservato nel
promemoria attivo. Il token non consente letture dopo retention; `true` continua a
richiedere un fascicolo con link attivo (410 se scaduto, 404 dopo cancellazione).
Una revoca completata elimina l'hash: ripetizioni su un promemoria eliminato danno 404.

`POST /api/cases/:id/family-erasure` (admin, `EraseFamilyRequest` esistente con
`confirmReference` e `confirmed:true`) accetta anche l'ID sorgente di un promemoria,
confermando il riferimento conservato. Risposta: `deletedCases` ora può essere zero;
`deletedReminders` è presente se sono stati cancellati promemoria. La cancellazione
singola di un fascicolo su richiesta elimina anche i promemoria del gruppo; nessuna
cancellazione su richiesta ne crea uno.

Audit `renewal.consent_updated`: solo boolean `consented`, eventuali
`consentTextVersion` intero e `consentLanguage` indice di `Language.options`, attore,
istante e riferimenti tecnici. Family-erasure include il conteggio `reminders` se
presente. Versione e rappresentanza restano distinte dall'identità civile verificata.
