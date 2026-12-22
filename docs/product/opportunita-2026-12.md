# Opportunità di prodotto prima dei piloti — dicembre 2026

**2 dicembre 2026, su `main` a `d688024`.** Revisione da responsabile di prodotto, fatta usando
l'app come i tre utenti veri: un cittadino (italiano e arabo) che fa l'ISEE dall'inizio alla fine,
un operatore il lunedì di gennaio con 40 pratiche da revisionare, il responsabile del CAF il primo
giorno (impostazioni, colleghi, rapporto). Non ripete il lavoro di design di
[`docs/design/audit-2026-12.md`](../design/audit-2026-12.md) né i bug di
[`docs/qa/bug-hunt-2026-12.md`](../qa/bug-hunt-2026-12.md): qui ci sono funzioni che mancano,
funzioni deboli e sospetti sui contenuti.

**Come è stato provato.** Server di sviluppo sulla porta 3405 con database demo appena popolato
(`pnpm db:seed`, poi `pnpm db:seed:volume -- --cases 240` per la coda del lunedì: 41 da
revisionare, 42 in revisione, 42 in attesa del cittadino), **senza chiavi AI** (motore a regole).
Chrome via Playwright: cittadino a 390×844, console a 1440×900. Le schermate sono in
`docs/screenshots/product-dec/` (cartella ignorata da git; si rigenerano con gli script
`citizen.mjs <lingua> <prefisso> "<racconto>"` e `console.mjs <email> <prefisso> <pagine…>`
della sessione). Prefissi: `cz-it-*` e `cz-ar-*` cittadino, `op-*` operatore sul seed normale,
`mon-*` il lunedì con volume, `adm-*` responsabile.

**Non provato:** i flussi con l'AI accesa (alcuni problemi sotto potrebbero non presentarsi con il
modello: è indicato voce per voce), email reali, un telefono vero, più operatori in contemporanea.
Le date strane della coda con volume («aspetta da 135 giorni», «aggiornata tra 7 giorni») vengono
dal seed di volume, che usa una data fissa di gennaio 2027: non sono difetti del prodotto.

## Il quadro in tre righe

- **Il cittadino** arriva in fondo, ma una famiglia di 4 persone risponde a **28 domande** e vede
  **14 documenti obbligatori**, dopo una schermata che promette «poche domande, circa 10 minuti».
  E la frase più comune di gennaio, «devo fare l'ISEE per l'assegno unico», fa perdere tutto quello
  che il cittadino ha raccontato.
- **L'operatore** trova il fascicolo ordinato, ma per la DSU ridigita ancora a mano codice fiscale,
  data e luogo di nascita, sesso, cognome di ogni familiare, indirizzo, telefono ed email: anche
  quelli che il cittadino ha già scritto. E quando il cittadino arriva allo sportello con i fogli in
  mano, la console non ha modo di caricarli.
- **Il responsabile** ha un rapporto onesto ma che, con i volumi di un pilota, nasconde perfino il
  totale delle pratiche; e una pagina Metriche che invece titola «−27 min per pratica» su un dato
  dichiarato. Per decidere se pagare gli manca proprio la misura che il protocollo richiede: i
  minuti netti.

## Classifica

Legenda. **Per chi:** C = cittadino, O = operatore, R = responsabile del CAF. **Tipo:** Nuova,
Miglioramento, Accuratezza. **Sforzo:** S ≤ 1 giorno, M 2–4 giorni, L oltre. **Contratto/DB:** se
serve toccare `packages/contracts` (va motivato nella PR) o aggiungere una migrazione.
**DA DECIDERE** = serve una scelta del fondatore prima di costruire.

| ID  | Titolo                                                                | Per chi | Tipo          | Sforzo | Contratto / DB    |
| --- | --------------------------------------------------------------------- | ------- | ------------- | ------ | ----------------- |
| P1  | «ISEE per l'assegno unico» non deve buttare via il racconto           | C       | Miglioramento | S      | No / No           |
| P2  | Modalità sportello: l'operatore carica i fogli e completa le risposte | O, C    | Nuova         | M–L    | Sì / Sì           |
| P3  | Prospetto DSU con quello che Avanti sa già (contatti, cognomi, casa)  | O       | Miglioramento | S–M    | Sì (parte B) / Sì |
| P4  | Anagrafica dal codice fiscale, con controllo del carattere finale     | O       | Nuova         | M      | Sì / No           |
| P5  | I familiari raccontati precompilano l'elenco del nucleo               | C       | Miglioramento | S      | No / No           |
| P6  | Metriche: niente «−27 min» su un numero dichiarato                    | R       | Miglioramento | S      | No / No           |
| P7  | Rapporto: il totale resta visibile anche con poche lingue             | R       | Miglioramento | S      | No / No           |
| P8  | Coda e «Avanti» per sportello                                         | O       | Miglioramento | S      | No / No           |
| P9  | Sollecito a chi ha iniziato e non ha inviato                          | O, C    | Nuova         | S–M    | Sì / No           |
| P10 | Registro dei tempi del pilota e «completa al primo appuntamento»      | R, O    | Nuova         | M      | Sì / Sì           |
| P11 | Meno domande per le famiglie e attese oneste all'ingresso             | C       | Miglioramento | M      | No / No           |
| P12 | Una sola attestazione della banca per saldo e giacenza                | C, O    | Accuratezza   | M      | No / No           |
| P13 | La domanda «secondo te è pronta?» solo quando c'è da decidere         | O, R    | Miglioramento | S      | No / No           |
| P14 | Inviti in blocco ai clienti dell'anno scorso (primo anno)             | R, O    | Nuova         | M      | Sì / No           |
| P15 | Appuntamento collegato al fascicolo                                   | O, C    | Nuova         | M      | Sì / Sì           |
| P16 | Segnalare all'operatore i casi da ISEE corrente                       | O       | Accuratezza   | S      | No / No           |
| P17 | Checklist ridotta per la DSU precompilata                             | C, O    | Accuratezza   | M–L    | Forse / No        |
| P18 | Promemoria automatici via SMS o WhatsApp                              | C, R    | Nuova         | M      | Sì / Forse        |
| P19 | Il 730 di aprile: spese, familiari a carico, delega                   | C, O    | Accuratezza   | L      | No / No           |
| P20 | Sospetti sui contenuti da passare all'agente normativo                | tutti   | Accuratezza   | S      | No / No           |

---

### P1 · «ISEE per l'assegno unico» non deve buttare via il racconto

- **Per chi:** cittadino. **Tipo:** miglioramento (comportamento che oggi perde dati).
- **Problema visto.** Racconto: «Devo fare l'ISEE per l'assegno unico e la mensa. Vivo con mia
  moglie e i nostri due figli, ho un conto Intesa e una Postepay, siamo in affitto e abbiamo una
  macchina.» Risposta: «Scegli la pratica che ti serve» con due pulsanti, ISEE ordinario e Assegno
  unico (`cz-it-04-dopo-racconto.png`). Tocco ISEE: la prima domanda è «Quante persone vivono nel
  tuo nucleo?» con **1** precompilato (`cz-it-05-scelta-pratica.png`), poi nucleo, conti, casa e
  auto vengono richiesti da capo. Con lo stesso racconto senza «per l'assegno unico» Avanti propone
  invece 4 persone, 2 rapporti, 1 veicolo e affitto. Cause nel codice: parità di punteggio fra ISEE
  e Assegno unico, quindi nessuna pratica (`packages/core/src/extraction.ts:408-415`); la scelta col
  pulsante azzera le risposte e non rilegge il racconto (`packages/api/src/citizen-turn.ts:64-71`).
  Provato senza AI: con il modello la classificazione potrebbe riuscire, ma la perdita alla scelta
  col pulsante resta.
- **Proposta.** (1) Nel core, «ISEE per/per l'/per il X» classifica `isee_ordinario` quando X è una
  prestazione che usa l'ISEE (assegno unico, mensa, asilo nido, bonus, università è già gestito):
  l'ISEE è la pratica, X diventa un'informazione per l'operatore. (2) Quando la pratica resta
  ambigua e il cittadino sceglie col pulsante, l'API riesegue l'estrazione sul primo racconto con la
  pratica scelta e mostra le stesse proposte da confermare che vedrebbe con un racconto chiaro.
- **Perché a gennaio.** L'ISEE di gennaio si fa soprattutto per rinnovare l'assegno unico: è la
  frase che sentiremo di più. Rifare tre domande già raccontate è il primo momento in cui il
  cittadino pensa «non mi ha capito».
- **File probabili:** `packages/core/src/extraction.ts`, `extraction-lexicons.ts`,
  `extraction.test.ts`, `packages/api/src/citizen-turn.ts`, `packages/api/src/citizen.ts`,
  `packages/core/src/demo-stories.ts` (un caso di accettazione in più).
- **Contratto/DB:** no / no.
- **Accettazione.** (a) Senza AI, «Devo fare l'ISEE per l'assegno unico, vivo con mia moglie e i
  nostri due figli» porta a `isee_ordinario` con proposta di 4 persone, nelle 8 lingue (un caso per
  lingua in `extraction.test.ts`). (b) Un racconto davvero ambiguo («devo fare ISEE e assegno
  unico») mostra ancora i due pulsanti; dopo il tocco su ISEE le proposte del racconto compaiono da
  confermare e nessuna domanda già coperta viene posta. (c) «Devo chiedere l'assegno unico» senza
  ISEE resta `assegno_unico`.

### P2 · Modalità sportello: l'operatore carica i fogli e completa le risposte

- **Per chi:** operatore (e il cittadino senza smartphone). **Tipo:** nuova.
- **Problema visto.** La console non ha un endpoint per caricare un documento né per correggere una
  risposta: le scritture dell'operatore sono stato, assegnazione, note e verifica delle voci
  (`packages/contracts/src/index.ts:1111-1126`, elenco delle route `/cases/:id/*` in
  `packages/api/src`). Quando il cittadino arriva con le fotocopie, o dice allo sportello che i figli
  sono tre e non due, l'operatore può solo rifiutare e chiedere un'integrazione. La guida suggerisce
  di aprire il link del cittadino sul PC (`docs/guide/operatori.md`, «Domande frequenti»), ma il
  link si vede una sola volta: per riaverlo bisogna rigenerarlo e quello del cittadino smette di
  funzionare.
- **Proposta.** Nel fascicolo, «Aggiungi dallo sportello»: (1) carica uno o più file (scanner,
  trascina, fotocamera del PC) su una voce scelta, con le stesse analisi e limiti dell'upload del
  cittadino e la provenienza «caricato dallo sportello» visibile nel fascicolo e nel registro;
  (2) «Correggi risposta» per le risposte dell'intervista e l'elenco del nucleo, con valore
  precedente conservato in cronologia e checklist ricalcolata. Il cittadino vede il documento nel
  suo link come gli altri. API: `POST /cases/:id/documents` (operatore, multipart) e
  `PATCH /cases/:id/answers` con `expectedUpdatedAt`.
- **Perché a gennaio.** Il percorso assistito è uno dei tre sottogruppi del pilota
  (`docs/gtm/pilota.md`, «Disegno del test nel picco») e l'obiezione 4 (`docs/gtm/obiezioni.md`).
  Senza questa funzione ogni foglio portato a mano esce dal fascicolo e la misura «completa al primo
  appuntamento» diventa falsa.
- **File probabili:** `packages/contracts/src/index.ts`, `packages/api/src/operator.ts` (o un nuovo
  `operator-documents.ts`), `packages/api/src/citizen.ts` (estrarre la logica di upload condivisa),
  `packages/db/src/schema.ts` + migrazione, `apps/web/src/components/console/dossier/checklist-section.tsx`,
  `dossier-view.tsx`.
- **Contratto/DB:** sì (due richieste nuove) / sì (`documents.uploaded_by_operator_id` nullable;
  evento audit «documento caricato dallo sportello»).
- **Accettazione.** (a) Un operatore carica un PDF su «Redditi 2025 · Lucia»: la voce passa a
  «caricato», il documento ha l'etichetta «dallo sportello» e il nome dell'operatore, il registro
  attività lo mostra senza nome file. (b) Correggere «Quante persone» da 3 a 4 aggiunge le voci del
  nuovo componente e la cronologia mostra «3 → 4, operatore X». (c) Un operatore di un altro CAF
  riceve 404. (d) Il cittadino vede il nuovo documento nel suo link e non può cancellarlo.

### P3 · Prospetto DSU con quello che Avanti sa già (contatti, cognomi, casa)

- **Per chi:** operatore. **Tipo:** miglioramento.
- **Problema visto.** Nel Prospetto DSU di una pratica pronta (`adm-02-fascicolo-Pronte.png`, testo
  in `adm-text.json`) il quadro FC1 mostra «Telefono — Manca» ed «E-mail — Manca» anche se il
  cittadino ha lasciato l'email all'invio: `buildDsuSheet` non riceve i contatti e marca quei campi
  sempre mancanti (`packages/core/src/dsu-sheet.ts:69-75`, `:399-410`). Il quadro B (via, civico,
  CAP, comune, provincia) è «Manca» per chi non è in affitto (`dsu-sheet.ts:218-220`): l'indirizzo
  di residenza non viene mai chiesto. L'editor del nucleo chiede solo nome e anno di nascita
  (`cz-it-07-q-members.png`): il cognome dei familiari arriva solo per il richiedente.
- **Proposta.** **Parte A (senza contratto):** passare a `buildDsuSheet` i contatti già nel fascicolo
  e riempire telefono/email del richiedente come «risposta del cittadino». **Parte B:** nel
  riepilogo prima dell'invio chiedere, facoltativo, l'indirizzo di residenza (via, civico, CAP,
  comune) e il cognome di ogni componente se diverso da quello del richiedente; riempiono il quadro
  B e i quadri A/FC come «risposta del cittadino, da confermare».
- **Perché a gennaio.** Ogni campo che il cittadino ha già scritto e l'operatore ricopia è il
  lavoro doppio che il protocollo misura come «campi ridigitati» (`docs/gtm/pilota.md`). Telefono
  ed email sono gratis.
- **File probabili:** `packages/core/src/dsu-sheet.ts`, `dsu-sheet.test.ts`,
  `packages/api/src/dossier.ts`, (B) `packages/contracts/src/index.ts` (`CitizenContact`),
  `apps/web/src/components/citizen/review-step.tsx`, `members-editor.tsx`, schema + migrazione.
- **Contratto/DB:** A no/no; B sì (`CitizenContact` con indirizzo facoltativo) / sì (colonne
  indirizzo cifrate o in chiaro: **DA DECIDERE** insieme alla DPIA, è un dato in più).
- **Accettazione.** (a) Pratica con email del cittadino: FC1 «E-mail» mostra l'indirizzo con il
  pallino «risposta del cittadino» e il pulsante Copia. (b) Con la parte B, una pratica con
  indirizzo compilato mostra il quadro B senza «Manca»; senza indirizzo resta «Manca». (c) I campi
  nuovi sono facoltativi: l'invio senza indirizzo funziona come oggi.

### P4 · Anagrafica dal codice fiscale, con controllo del carattere finale

- **Per chi:** operatore. **Tipo:** nuova.
- **Problema visto.** Per ogni componente il prospetto rimanda al documento per codice fiscale, data
  e comune di nascita, sesso e cittadinanza («Apri Codice fiscale / tessera sanitaria», «Apri
  Documento d'identità», `adm-text.json`). Per una famiglia di 4 sono 16 campi letti da un'immagine
  e ridigitati, il lavoro più lento e più soggetto a errori del gennaio. `MemberInput.taxCode`
  esiste già nel contratto (`packages/contracts/src/index.ts:123-126`) ma nessuno lo compila.
- **Proposta.** Funzione pura nel core: valida il codice fiscale (formato, omocodia, carattere di
  controllo) e ne ricava data di nascita, sesso e codice catastale del luogo di nascita, tradotto
  in comune o Stato estero con una tabella dei codici catastali presa da fonte ufficiale e citata in
  `docs/research/`. Nel prospetto, per ogni componente, un campo «Codice fiscale» che l'operatore
  digita una volta (o conferma, se il copilota con AI lo ha letto dalla tessera): data, sesso e
  luogo compaiono da copiare con la fonte «ricavato dal codice fiscale». Un carattere di controllo
  sbagliato è un avviso bloccante sul campo, non sulla pratica. Endpoint
  `PATCH /cases/:id/members/:memberId` con `taxCode` (e `lastName`, che serve a P3).
- **Perché a gennaio.** Un codice fiscale sbagliato nella DSU è un errore che torna indietro dopo
  settimane. È il punto in cui Avanti fa meglio della fotocopia e del WhatsApp senza promettere
  integrazioni.
- **File probabili:** nuovo `packages/core/src/codice-fiscale.ts` + test + dati (`codici-catastali`),
  `packages/core/src/dsu-sheet.ts`, `packages/contracts/src/index.ts`, `packages/api/src/operator.ts`,
  `apps/web/src/components/console/dossier/dsu-sheet-section.tsx`, `docs/research/` (fonte).
- **Contratto/DB:** sì (richiesta per il componente) / probabilmente no: lo schema DB non ha una
  colonna per il codice fiscale, ma `MemberInput` lo ammette e il nucleo vive nelle risposte; va
  deciso se un dato inserito dall'operatore stia lì (con provenienza) o in una colonna propria.
- **Accettazione.** (a) Un codice fiscale valido di prova produce data, sesso e luogo corretti,
  compresi un caso di omocodia e un nato all'estero. (b) Un carattere di controllo errato mostra
  «Il codice fiscale non torna: controlla l'ultima lettera» e non riempie gli altri campi. (c) Il
  codice fiscale non compare nei log né nel registro attività. (d) La tabella dei codici ha fonte e
  data nel documento di ricerca.

### P5 · I familiari raccontati precompilano l'elenco del nucleo

- **Per chi:** cittadino. **Tipo:** miglioramento (comportamento atteso dall'architettura, non
  osservato).
- **Problema visto.** In arabo, «أعيش مع زوجتي وأطفالي الثلاثة» (con mia moglie e i miei tre
  figli) diventa la proposta «5 persone», ma l'editor del nucleo arriva con i ruoli non scelti
  (`cz-ar-05-dopo-racconto.png`, `cz-ar-06-q-members.png`). Riprodotto anche in italiano via API:
  dopo la conferma delle proposte di «vivo con mia moglie e i nostri due figli» le risposte
  contengono solo `household_count: 4`, senza `household_roles`, e l'editor
  (`apps/web/src/components/citizen/conversation-step.tsx:192`) non ha nulla da precompilare.
  L'estrazione i ruoli li trova (`packages/core/src/extraction.ts:371`), ma non diventano una
  proposta. Provato senza AI.
- **Proposta.** Conservare i ruoli estratti come fatto collegato alla proposta del numero di
  persone; quando il cittadino conferma, l'editor parte con «Io», «Coniuge o partner», «Figlio o
  figlia» ×2 già selezionati e chiede solo i nomi.
- **Perché a gennaio.** L'editor del nucleo è la domanda più lunga dell'intervista; ripetere quello
  appena detto è dove la conversazione sembra un modulo.
- **File probabili:** `packages/api/src/citizen.ts` (proposte iniziali), `conversation-routes.ts`
  (conferma), `apps/web/src/components/citizen/conversation-step.tsx`, `members-editor.tsx`, test API.
- **Contratto/DB:** no / no (`household_roles` è già un valore di risposta ammesso).
- **Accettazione.** Dopo «vivo con mia moglie e i nostri due figli» e la conferma, l'editor mostra
  4 righe con i ruoli selezionati, in italiano, arabo e bengalese; rifiutare la proposta del numero
  lascia l'editor vuoto come oggi.

### P6 · Metriche: niente «−27 min» su un numero dichiarato

- **Per chi:** responsabile. **Tipo:** miglioramento (onestà del dato).
- **Problema visto.** La pagina Metriche apre con «**−27 min** per pratica allo sportello, rispetto
  a prima di Avanti» (`mon-04-_console_metriche.png`;
  `apps/web/src/app/console/(app)/metriche/page.tsx:214`): è la differenza fra la revisione in
  console (dalla prima azione a «pronta») e i 45 minuti **dichiarati** nelle impostazioni. Lo stesso
  CAF, nel Rapporto, legge che quei tempi «sono di calendario: non si confrontano con i minuti di
  lavoro» e che la soglia è «dati insufficienti» (`adm-06-_console_rapporto.png`). Un responsabile
  diffidente vede due pagine che si contraddicono e smette di credere a entrambe.
- **Proposta.** Il titolo diventa i due numeri affiancati senza sottrazione («Revisione in console
  18 min · prima di Avanti, dichiarato 45 min») con la frase già usata nel Rapporto; la differenza
  compare solo quando esiste una misura del registro tempi (P10).
- **Perché a gennaio.** È il numero che il responsabile mostrerà alla rete. Se a marzo il
  cronometro dice 6 minuti, oggi non deve aver visto 27.
- **File probabili:** `apps/web/src/app/console/(app)/metriche/page.tsx`, eventuale test e2e
  `console-*.spec.ts`.
- **Contratto/DB:** no / no.
- **Accettazione.** Nessuna pagina mostra una differenza di minuti calcolata dalla baseline
  dichiarata; Metriche e Rapporto usano la stessa frase sul significato dei tempi.

### P7 · Rapporto: il totale resta visibile anche con poche lingue

- **Per chi:** responsabile. **Tipo:** miglioramento.
- **Problema visto.** Con 16 pratiche il rapporto mostra «Pratiche avviate —», «Inviate —»,
  «Complete al primo invio —», «Nascosto perché 7 lingue hanno meno di 5 pratiche»
  (`adm-06-_console_rapporto.png`; `apps/web/src/app/console/(app)/rapporto/hidden-reason.ts:42`,
  `packages/api/src/pilot-report.ts:25-46`). In un pilota vero ci sarà quasi sempre una lingua con
  1–4 pratiche: il totale sparirebbe per tutto il trimestre.
- **Proposta.** Prima della soppressione complementare, accorpare le lingue e i tipi sotto 5 in
  «Altre lingue (n)», così il totale non permette di ricavare nessuna cella e resta visibile.
  **DA DECIDERE:** se il rapporto interno del CAF (che è il titolare dei dati) debba sopprimere come
  quello da condividere, o se basti sopprimere all'export PDF/CSV.
- **Perché a gennaio.** Il responsabile apre il rapporto a fine gennaio per capire «quante ne
  abbiamo fatte»: «—» al posto del totale sembra un errore.
- **File probabili:** `packages/api/src/pilot-report.ts`, `pilot-report.test.ts`,
  `apps/web/src/app/console/(app)/rapporto/hidden-reason.ts`, `rapporto/page.tsx`.
- **Contratto/DB:** no (le chiavi di gruppo restano stringhe) / no.
- **Accettazione.** Con 60 pratiche di cui 3 in ucraino e 2 in bengalese: totale avviate visibile,
  «Altre lingue: 5», nessuna cella ricavabile per differenza (test con tutte le combinazioni del
  caso).

### P8 · Coda e «Avanti» per sportello

- **Per chi:** operatore. **Tipo:** miglioramento.
- **Problema visto.** Il CAF demo ha due sportelli; la coda del lunedì mescola Milano Centro e
  Milano Loreto senza filtro (`mon-01-coda.png`: filtri pratica, operatore, priorità, ordine). L'API
  accetta già `officeId` (`packages/contracts/src/index.ts:714`) ma la pagina non lo usa
  (`apps/web/src/app/console/(app)/page.tsx`). Anche il «Prossimo» di «Avanti!» viene da qualunque
  sportello.
- **Proposta.** Filtro «Sportello» nella barra dei filtri, nell'URL come gli altri; predefinito sullo
  sportello dell'operatore quando ne ha uno solo; «Avanti» e «Prossima pratica» rispettano il
  filtro.
- **Perché a gennaio.** Con 40 pratiche in coda, l'operatore di Loreto non deve chiamare il
  cittadino seduto a Centro.
- **File probabili:** `apps/web/src/app/console/(app)/page.tsx`,
  `apps/web/src/components/console/next-up.tsx`, `dossier/use-next-case.ts`, e2e
  `console-next-up.spec.ts`.
- **Contratto/DB:** no / no.
- **Accettazione.** Scegliendo «Milano Loreto» la lista, i conteggi delle schede e il «Prossimo»
  contengono solo pratiche di Loreto; ricaricando la pagina il filtro resta.

### P9 · Sollecito a chi ha iniziato e non ha inviato

- **Per chi:** operatore, cittadino. **Tipo:** nuova.
- **Problema visto.** «In compilazione» è la scheda più piena del lunedì (48, `mon-text.json`). I
  promemoria automatici esistono solo dopo una richiesta d'integrazione e solo via email
  (`docs/guide/operatori.md`, «Risposte rapide e promemoria»); «Avvisa il cittadino» con
  WhatsApp/SMS esiste per integrazione e pratica pronta. Per chi si è fermato a metà non c'è niente,
  eppure la conversione (≥70% delle avviate) è una delle tre soglie del pilota.
- **Proposta.** Nella scheda «In compilazione», per le pratiche ferme da almeno N giorni, «Avvisa il
  cittadino» prepara un messaggio nella sua lingua e in italiano: «Ti mancano X domande e Y
  documenti, riprendi dal link che hai salvato» (con nuovo link solo se l'operatore lo rigenera,
  come oggi). Filtro «Ferme da più di 3 giorni». Stesso registro «avviso preparato da…».
- **Perché a gennaio.** Ogni pratica recuperata è un cittadino che non arriva allo sportello a mani
  vuote.
- **File probabili:** `apps/web/src/lib/citizen/handoff-messages.ts`,
  `apps/web/src/components/console/share-citizen-link.tsx`, `packages/api/src/citizen-handoff.ts`,
  `packages/contracts/src/index.ts` (`CitizenHandoff`), pagina coda.
- **Contratto/DB:** sì (un tipo di messaggio in più nel handoff) / no.
- **Accettazione.** Su una pratica in compilazione con 3 documenti mancanti, il messaggio in arabo
  nomina i numeri giusti senza nomi di persone o banche; la cronologia registra «avviso preparato»;
  su una pratica inviata il pulsante prepara i messaggi di oggi, non questo.

### P10 · Registro dei tempi del pilota e «completa al primo appuntamento»

- **Per chi:** responsabile, operatore. **Tipo:** nuova.
- **Problema visto.** Due delle tre soglie del Rapporto restano «Dati insufficienti» per costruzione:
  «Si misura con il cronometro durante il pilota» e «Serve il confronto con le pratiche complete al
  primo appuntamento prima di Avanti» (`adm-06-_console_rapporto.png`). Il protocollo dice che il
  cronometro con pause «è una procedura del pilota, non una funzione aggiunta al prodotto»
  (`docs/gtm/pilota.md`). In pratica vuol dire un foglio Excel per sede, compilato nel mese più
  pieno dell'anno, e un rapporto che a marzo non può dare l'esito che serve per vendere.
- **Proposta.** Pagina «Tempi del pilota» (admin e operatori): per ogni pratica, anche del percorso
  abituale senza Avanti, l'operatore registra percorso, minuti attivi (cronometro con pausa nel
  fascicolo, o inserimento a mano), contatti extra e, alla chiusura, una domanda a un tocco: «Al
  primo appuntamento aveva tutto? Sì / No, mancava…». Il Rapporto usa queste righe per le soglie 1 e
  2, con campione, mediana e quartili, e dichiara quante pratiche non hanno tempo registrato.
  Nessun dato del cittadino nelle righe del percorso abituale: solo un codice interno della sede.
  **DA DECIDERE:** assegnazione dei due percorsi (casuale o a blocchi), chi cronometra e se la
  domanda alla chiusura è obbligatoria.
- **Perché a gennaio.** Il pilota parte a gennaio: se il registro non esiste dal primo giorno, la
  misura di marzo è persa.
- **File probabili:** `packages/contracts/src/pilot-report.ts`, `packages/api/src/pilot-report.ts`,
  nuovo `packages/api/src/pilot-timings.ts`, `packages/db/src/schema.ts` + migrazione, nuova pagina
  `apps/web/src/app/console/(app)/tempi/`, `dossier-aside.tsx` (cronometro).
- **Contratto/DB:** sì / sì (tabella `pilot_timings`).
- **Accettazione.** (a) Con 50 righe per percorso il Rapporto mostra l'esito della soglia «5 minuti
  netti» con mediana e numerosità; con 49 resta «dati insufficienti». (b) Le righe del percorso
  abituale non accettano nomi o codici fiscali (validazione). (c) Export CSV del registro senza dati
  personali.
- **Stato (21 dicembre).** Costruito, spento per default. L'export non è riga per riga ma per mese,
  sportello e percorso, su mesi chiusi: con periodi liberi due file sottratti davano i tempi di una
  persona. Il risultato di marzo arriva il 12 aprile. Scelte e punti legali in
  [tempi-lavoro.md](../research/tempi-lavoro.md).

### P11 · Meno domande per le famiglie e attese oneste all'ingresso

- **Per chi:** cittadino. **Tipo:** miglioramento.
- **Problema visto.** L'ingresso promette «Rispondi a poche domande» e «Circa 10 minuti»
  (`cz-it-01-ingresso.png`; `apps/web/src/lib/citizen/messages-core.ts:102`, `:117`). Una famiglia
  di 4 con un conto, un'auto e l'affitto ha risposto a **28 domande**; la stima mostrata alla prima
  domanda era «16–43» (`cz-it-log.json`). Quattro sono «X aveva redditi o aiuti economici nel 2025?»,
  una per persona, anche per i figli; ogni rapporto finanziario costa tre domande (tipo, banca,
  intestatario).
- **Proposta.** (1) Una sola domanda a scelta multipla «Chi ha avuto redditi o aiuti nel 2025?» con
  «Nessuno», come già si fa per «Chi aveva un'attività in proprio» (`selectMembers` in
  `packages/core/src/catalog.ts`). (2) Il tipo di rapporto dedotto dal nome dell'istituto quando è
  ovvio (Postepay, libretto), chiesto solo altrimenti. (3) All'ingresso, al posto di «poche domande»:
  «Di solito 10–20 minuti, dipende dalla famiglia» e un elenco richiudibile «Tieni a portata di
  mano»: documento, tessere sanitarie, CU, estratti della banca. Le cifre vanno misurate (eval o
  pilota), non inventate.
- **Perché a gennaio.** Chi abbandona a metà non arriva nel rapporto come consegna e torna allo
  sportello senza documenti.
- **File probabili:** `packages/core/src/catalog.ts`, `interview.ts`, `question-estimate.ts`,
  `checklist.ts` (dipendenze delle voci di reddito), `dsu-sheet.ts` (flag per componente),
  `apps/web/src/lib/citizen/messages-core.ts` e cataloghi delle 8 lingue,
  `apps/web/src/components/citizen/office-start.tsx`.
- **Contratto/DB:** no / no; **attenzione** alle pratiche già aperte con `income_present_<id>`: il
  core deve leggere entrambe le forme.
- **Accettazione.** La stessa famiglia di 4 arriva ai documenti con almeno 3 domande in meno; la
  checklist e il prospetto restano identici (test che confronta le due forme); i fascicoli già in
  corso continuano senza domande ripetute.

### P12 · Una sola attestazione della banca per saldo e giacenza

- **Per chi:** cittadino, operatore. **Tipo:** accuratezza/completezza della checklist.
- **Problema visto.** Ogni rapporto produce due voci obbligatorie, «Saldo al 31/12/2025 e dati del
  rapporto» e «Giacenza media 2025» (`cz-it-34-documenti.png`, `op-03-fascicolo-Darevisionare-top.png`).
  Il testo dice «Puoi usare lo stesso file del saldo se contiene entrambi i dati», ma un documento è
  legato a una sola voce (`DocumentSummary.checklistItemId`, `packages/contracts/src/index.ts:253`):
  il cittadino deve caricare due volte lo stesso PDF (che oggi diventa due documenti, QA-08), e la
  richiesta d'integrazione elenca due mancanti per un solo foglio da chiedere alla banca.
- **Proposta.** Una voce per rapporto, «Attestazione della banca o delle Poste per l'ISEE: saldo al
  31/12 e giacenza media 2025», con il prospetto DSU che continua a puntare due campi allo stesso
  documento. Da far confermare all'agente normativo che il documento tipico della banca contiene
  entrambi i valori.
- **Perché a gennaio.** Meno voci per il cittadino, meno doppi nel fascicolo, richieste
  d'integrazione più corte.
- **File probabili:** `packages/core/src/requirements.ts`, `checklist.ts`, `dsu-sheet.ts`,
  `request-labels.ts`, `near-ready.ts` (campi critici), `document-reuse.ts`, test.
- **Contratto/DB:** no / no; i fascicoli esistenti con due voci vanno lasciati come sono
  (`CATALOG_VERSION` nuova).
- **Accettazione.** Un rapporto = una voce obbligatoria; nel prospetto «Saldo» e «Giacenza media»
  aprono lo stesso documento; un fascicolo creato con la versione precedente si apre senza voci
  orfane.

### P13 · La domanda «secondo te è pronta?» solo quando c'è da decidere

- **Per chi:** operatore, responsabile (qualità della misura «quasi pronta»). **Tipo:**
  miglioramento.
- **Problema visto.** Aprendo da amministratrice una pratica già **Pronta**, il fascicolo chiede
  «Prima di guardare: secondo te è pronta? Sì / Non ancora» (`adm-03-fascicolo-Pronte-top.png`).
  La condizione dipende solo dalla modalità in ombra e dalla versione, non dallo stato
  (`packages/api/src/near-ready-view.ts:76-84`). Una risposta data su una pratica già decisa non è
  cieca e sporca la precisione misurata nel Rapporto; per chi apre solo per consultare è rumore.
- **Proposta.** Chiedere il giudizio cieco solo su pratiche `submitted` o `in_review` e solo
  all'operatore assegnato o a chi sta per fare la prima azione.
- **Perché a gennaio.** La calibrazione del «quasi pronta» richiede 300 casi puliti
  (`adm-06`): ogni giudizio non cieco li rovina.
- **File probabili:** `packages/api/src/near-ready-view.ts`, `near-ready-view.test.ts`,
  `apps/web/src/components/console/dossier/near-ready-panel.tsx`.
- **Contratto/DB:** no / no.
- **Accettazione.** Su pratiche Pronte, Chiuse o In attesa del cittadino la striscia non compare;
  su una Da revisionare compare come oggi.

### P14 · Inviti in blocco ai clienti dell'anno scorso (primo anno)

- **Per chi:** responsabile, operatore. **Tipo:** nuova.
- **Problema visto.** «Rinnovi ISEE» lavora solo sulle famiglie che hanno già fatto l'ISEE **in
  Avanti** (`op-06-_console_rinnovi.png`). Al primo gennaio di un pilota non ce n'è nessuna: i
  clienti ricorrenti del CAF sono nel gestionale. Oggi per invitarne 200 servono 200 «Nuova
  pratica» una per una.
- **Proposta.** «Invita da un elenco»: l'admin incolla o carica un CSV con nome, cellulare, lingua
  (facoltativa) e sportello; Avanti crea fino a 50 pratiche per volta come fa «Prepara N rinnovi» e
  mostra per ognuna il messaggio WhatsApp/SMS da inviare dal telefono dello sportello (nessun invio
  automatico). Il file non viene conservato. **DA DECIDERE:** base del contatto e informativa (il CAF
  contatta i propri clienti; va scritto nell'accordo art. 28 e nella DPIA), e se partire solo dai
  clienti che hanno già un appuntamento.
- **Perché a gennaio.** È la leva più forte del CAF a dicembre: far preparare i documenti ai clienti
  che torneranno comunque, prima del picco.
- **File probabili:** `packages/contracts/src/index.ts`, `packages/api/src/renewals.ts` (o nuovo
  `bulk-invite.ts`), `apps/web/src/app/console/(app)/rinnovi/page.tsx`, test.
- **Contratto/DB:** sì (richiesta di creazione in blocco) / no (riusa `cases`).
- **Accettazione.** Un CSV di 120 righe crea le pratiche in tre lotti con link mostrati una volta;
  righe con telefono non valido sono segnalate e saltate; nessun nome del CSV finisce nei log; il
  registro attività conta «N pratiche create da elenco» senza nominativi.

### P15 · Appuntamento collegato al fascicolo

- **Per chi:** operatore, cittadino. **Tipo:** nuova.
- **Problema visto.** Avanti non sa quando il cittadino verrà allo sportello: c'è solo il link
  esterno di prenotazione (`Office.bookingUrl`, `packages/contracts/src/index.ts:372-382`; nessuna
  occorrenza di «appuntamento» nello schema DB). La coda ordina per arrivo o attesa, non per «chi
  viene domani».
- **Proposta.** Campo facoltativo «Appuntamento» (data e ora) nella Nuova pratica e nel fascicolo;
  la coda ha l'ordinamento «Appuntamento più vicino» e l'etichetta «domani alle 10»; il cittadino
  vede la data nel suo link; con email (o P18) un promemoria due giorni prima con i documenti
  ancora mancanti. Nessuna agenda in Avanti: la data la inserisce chi prende l'appuntamento.
  **DA DECIDERE:** se ha senso senza integrazione con l'agenda che il CAF usa già (doppio
  inserimento) e quale sede lo vuole davvero.
- **Perché a gennaio.** L'operatore prepara il fascicolo il giorno prima e il cittadino arriva con
  quello che manca, invece di scoprirlo allo sportello.
- **File probabili:** contratti, `packages/db/src/schema.ts` + migrazione, `packages/api/src/operator.ts`,
  `notifications.ts`, `new-case-dialog.tsx`, pagina coda, `done-step.tsx`.
- **Contratto/DB:** sì / sì.
- **Accettazione.** Una pratica con appuntamento domani è prima nell'ordinamento dedicato; il
  promemoria parte una volta sola e non contiene link né nomi di documenti oltre alle categorie.

### P16 · Segnalare all'operatore i casi da ISEE corrente

- **Per chi:** operatore. **Tipo:** accuratezza/completezza.
- **Problema visto.** L'intervista ISEE non chiede variazioni recenti di lavoro o reddito. L'Aiuto
  dell'operatore propone proprio «Quando serve l'ISEE corrente invece di quello ordinario?»
  (`op-07-_console_aiuto.png`) e il prospetto dice che l'ISEE corrente «richiede percorsi specifici
  del CAF» (`adm-text.json`). Chi ha perso il lavoro a ottobre lo scopre allo sportello.
- **Proposta.** Una domanda sì/no a fine intervista («Negli ultimi mesi qualcuno ha perso o cambiato
  lavoro, o ha avuto un calo forte di reddito?») che non cambia la checklist ma produce un avviso
  per l'operatore «valutare ISEE corrente», con la fonte nella base normativa. Testo e condizioni
  **da verificare** dall'agente normativo prima di scriverli.
- **Perché a gennaio.** È una scelta che cambia la pratica: meglio saperlo prima dell'appuntamento.
- **File probabili:** `packages/core/src/catalog.ts`, `evaluation.ts` (avviso),
  `knowledge-data.ts`, `docs/research/isee-2027.md`.
- **Contratto/DB:** no / no.
- **Accettazione.** Rispondendo «sì» il fascicolo mostra l'avviso informativo con la fonte e
  nessuna voce nuova nella checklist; rispondendo «no» nulla cambia.

### P17 · Checklist ridotta per la DSU precompilata

- **Per chi:** cittadino, operatore. **Tipo:** accuratezza (da ricerca).
- **Problema visto.** La checklist chiede sempre CU, saldo e giacenza a tutti, e il prospetto nota
  che alcuni dati sono «da documenti e/o precompilato INPS/AdE» (`packages/core/src/dsu-sheet.ts:449`;
  `docs/research/dsu-prospetto.md:47`). Se il CAF lavora sulla precompilata, una parte dei documenti
  chiesti al cittadino potrebbe non servire, e potrebbero servire invece gli elementi di riscontro
  per i componenti maggiorenni (`docs/research/integrations.md`, «DSU e ISEE precompilato INPS»).
- **Proposta.** Impostazione del CAF «Lavoriamo con la DSU precompilata» che riduce la checklist ai
  dati non precompilati e aggiunge quelli necessari all'accesso, **solo dopo** che l'agente
  normativo ha verificato su fonti INPS cosa la precompilata copre nel 2027. **DA DECIDERE:** se
  offrirla al pilota o tenerla per l'anno dopo.
- **Perché a gennaio.** Potrebbe essere il taglio di documenti più grande per il cittadino; ma solo
  se è giusto.
- **File probabili:** `packages/core/src/requirements.ts`, `checklist.ts`, `dsu-sheet.ts`, impostazioni.
- **Contratto/DB:** forse (un'impostazione) / no.
- **Accettazione.** Da scrivere dopo la verifica normativa.

### P18 · Promemoria automatici via SMS o WhatsApp

- **Per chi:** cittadino, responsabile. **Tipo:** nuova.
- **Problema visto.** I promemoria automatici partono solo via email; molti cittadini lasciano solo
  il telefono (`docs/guide/operatori.md`, «Avvisare chi non ha l'email»), e per loro resta il
  messaggio preparato a mano dall'operatore.
- **Proposta.** Un adattatore SMS (o WhatsApp Business) nell'outbox già esistente, con gli stessi
  testi senza link né dati, limiti per destinatario e consenso. **DA DECIDERE:** fornitore,
  costo per messaggio (incluso nel piano o no), DPA e trasferimenti; senza chiavi resta il
  fallback di oggi. Nessuna integrazione esiste ancora: è lavoro nuovo.
- **Perché a gennaio.** Senza questo, P9 e i promemoria d'integrazione dipendono dal tempo
  dell'operatore nel mese peggiore.
- **File probabili:** `packages/api/src/notifications.ts`, `email.ts` (astrazione del canale),
  `notification-config.ts`, impostazioni, `docs/DEPLOY.md`.
- **Contratto/DB:** sì (canale nelle impostazioni) / forse (colonna canale nell'outbox).
- **Accettazione.** Senza chiave, nessun invio e stato del sistema «solo registro»; con chiave di
  prova, un promemoria d'integrazione arriva come SMS nella lingua del cittadino, al massimo due.

### P19 · Il 730 di aprile: spese, familiari a carico, delega

- **Per chi:** cittadino, operatore. **Tipo:** accuratezza/completezza (beta).
- **Problema visto.** Racconto «Devo fare il 730, sono dipendente, ho spese mediche e pago
  l'affitto»: tre domande (nucleo, spese sì/no, estero) e una checklist con «Redditi 2026: CU,
  **dichiarazione** e altri redditi», «Spese 2026: ricevute, fatture e prove di pagamento» come voce
  unica, e «Chi vive nel nucleo familiare?» che è un concetto ISEE (per il 730 contano i familiari a
  carico). Nessuna voce per la delega di accesso al 730 precompilato, che la ricerca indica come
  passaggio del CAF (`docs/research/integrations.md`, «730 precompilato»).
- **Proposta.** Prima di aprile: familiari a carico al posto del nucleo, spese per categoria (con le
  sole categorie che il cittadino dichiara), voce «delega per il precompilato» come promemoria per lo
  sportello, testo dei redditi senza «dichiarazione». Tutto da costruire con l'agente normativo e le
  fonti AdE.
- **Perché ora.** Non serve a gennaio, ma va iniziato a febbraio per arrivare ad aprile.
- **File probabili:** `packages/core/src/catalog.ts`, `requirements.ts`, `knowledge-data.ts`,
  `docs/research/modello-730.md`.
- **Contratto/DB:** no / no.
- **Accettazione.** Da scrivere con la ricerca; minimo: nessuna domanda «nucleo familiare» nel 730.

### P20 · Sospetti sui contenuti da passare all'agente normativo

Non verificati: sono cose notate usando il prodotto, da controllare su fonte ufficiale.

1. **Copia sbagliata, verificata nel codice.** La voce «Genitore non convivente: situazione da
   verificare al CAF» usa il «dove lo trovo» della disabilità: «Porta il verbale o il
   provvedimento completo; il CAF valuta il caso senza richiedere diagnosi ulteriori»
   (`packages/core/src/requirements.ts:94-95` usato da `parent` a `:341-354`; visibile in
   `cz-it-log.json`). Serve un testo proprio, nelle 8 lingue.
2. **Documento d'identità per cittadini stranieri.** Il «dove lo trovo» dice «Per rinnovarlo,
   contatta il Comune» (`requirements.ts:15`) anche per chi ha un passaporto o un permesso di
   soggiorno; per la DSU di un cittadino non UE, quale documento d'identità basta?
3. **Carte prepagate.** Il tipo di rapporto propone «Conto, libretto o carta con IBAN»
   (`catalog.ts:207-215`): le carte prepagate senza IBAN e i conti di pagamento vanno dichiarati?
4. **Titoli di Stato e buoni postali.** La domanda è sì/no (`catalog.ts:247-256`) e la voce è
   «verifica esclusione»: per applicare l'esclusione il CAF ha comunque bisogno del valore?
5. **Domanda sull'università** posta a famiglie senza componenti in età universitaria (l'anno di
   nascita è facoltativo): condizionarla all'età quando c'è?
6. **«Circa 10 minuti»** all'ingresso (`messages-core.ts:117`) contro `estimatedMinutes: 15` nel
   catalogo (`catalog.ts:38`) e 25–26 minuti nei dati demo: allineare a una misura.
7. **Modello DSU 2027:** il prospetto dice «modello 2027 non verificato» (`adm-text.json`): va
   aggiornato appena INPS pubblica modello e istruzioni.

- **File probabili:** `packages/core/src/requirements.ts`, `catalog.ts`, `dsu-sheet.ts`,
  `docs/research/isee-2027.md`. **Contratto/DB:** no / no.
- **Accettazione.** Ogni punto chiuso con una fonte in `docs/research/` o rimosso con il motivo.

---

## Pacchetti di lavoro per i prossimi 1–2 giorni

Tre implementatori, un worktree ciascuno in `.worktrees/`, file che non si sovrappongono. Ognuno
chiude con `pnpm check` e `pnpm build` verdi e le schermate prima/dopo.

### WP-A · Il racconto del cittadino vale (P1, P5, P11)

- **Cosa:** classificazione «ISEE per X» e rilettura del racconto dopo la scelta (P1); ruoli del
  nucleo precompilati (P5); redditi in una domanda, tipo di rapporto dedotto, ingresso con attese
  oneste e «Tieni a portata di mano» (P11).
- **File:** `packages/core/src/extraction*.ts`, `catalog.ts`, `interview.ts`,
  `question-estimate.ts`, `demo-stories.ts`; `packages/api/src/citizen-turn.ts`, `citizen.ts`
  (solo turni e proposte), `conversation-routes.ts`; `apps/web/src/components/citizen/*`,
  `apps/web/src/lib/citizen/messages-core.ts` e cataloghi.
- **Non tocca:** `dsu-sheet.ts`, `requirements.ts`, console.
- **Fatto quando:** la famiglia di 4 di questa revisione, raccontata con «per l'assegno unico»,
  arriva ai documenti con le proposte confermate, i ruoli già scelti e almeno 3 domande in meno, in
  italiano e in arabo.

### WP-B · Il prospetto si copia, non si ridigita (P3 parte A, P4, P20.1)

- **Cosa:** contatti del cittadino nel prospetto (P3-A); modulo codice fiscale nel core con tabella
  dei codici catastali da fonte ufficiale e campo nel prospetto con endpoint per il componente (P4);
  testo proprio per la voce «genitore non convivente» (P20.1).
- **File:** `packages/core/src/dsu-sheet.ts`, nuovo `codice-fiscale.ts` + dati,
  `requirements.ts` (solo la voce `parent`), `packages/api/src/dossier.ts`, `operator.ts`,
  `packages/contracts/src/index.ts` (solo la richiesta per il componente, da motivare nella PR),
  `apps/web/src/components/console/dossier/dsu-sheet-section.tsx`, `docs/research/` (fonte).
- **Non tocca:** flusso cittadino, coda, rapporto.
- **Fatto quando:** nella pratica pronta del seed, digitando un codice fiscale di prova per ogni
  componente, i quadri A e FC1 non hanno più «Apri documento» per data, sesso e luogo di nascita;
  telefono ed email sono compilati.

### WP-C · Console del lunedì e del responsabile (P6, P7, P8, P13)

- **Cosa:** Metriche senza differenza dichiarata (P6); totale visibile nel Rapporto con lingue
  accorpate (P7, con la scelta del fondatore sulla soppressione interna); filtro sportello in coda e
  in «Avanti» (P8); giudizio cieco solo sulle pratiche da decidere (P13).
- **File:** `apps/web/src/app/console/(app)/metriche/page.tsx`, `rapporto/*`,
  `apps/web/src/app/console/(app)/page.tsx`, `components/console/next-up.tsx`,
  `dossier/use-next-case.ts`, `dossier/near-ready-panel.tsx`; `packages/api/src/pilot-report.ts`,
  `near-ready-view.ts` e relativi test.
- **Non tocca:** core, flusso cittadino, contratti.
- **Fatto quando:** sulla coda con volume, «Milano Loreto» filtra lista, conteggi e «Prossimo»; il
  Rapporto con il seed mostra il totale delle avviate; nessuna pagina titola «−N min».

**Subito dopo (giorni 3–5):** P2 (modalità sportello) come pacchetto unico, perché tocca upload,
contratti e fascicolo insieme; poi P9 e P10. P14, P15, P17 e P18 aspettano le decisioni del
fondatore indicate sopra.
