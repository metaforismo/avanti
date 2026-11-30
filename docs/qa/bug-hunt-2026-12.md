# Caccia ai bug — dicembre 2026

Revisione di `main` a `7c8bfdc` (dopo le PR #136–#140), il 30 novembre 2026, su ambiente
locale: `pnpm db:migrate && pnpm db:seed`, `next dev` su `localhost:3406`, PGlite, nessuna
chiave AI (motore euristico). Il prodotto è stato guidato con Playwright (Chrome, telefono
390 e 320 px con touch, desktop 1440 px) e con chiamate dirette alle API. La lettura del codice
ha coperto i diff recenti in `apps/web/src`.

Ogni bug sotto è stato **riprodotto**. Dove c'è un test, è marcato `test.fixme`: chi corregge
toglie `.fixme`, il test deve passare. I test sono stati eseguiti senza `.fixme` contro il
server locale e falliscono tutti per il motivo descritto:

- `apps/web/e2e/qa-citizen.spec.ts` (progetto `mobile`)
- `apps/web/e2e/qa-console.spec.ts` (progetto `desktop`)
- `apps/web/e2e/qa-landing.spec.ts` (progetti `desktop` e `mobile`; verificati su `desktop`)

Per eseguirli su un server già acceso:
`E2E_BASE_URL=http://localhost:3406 npx playwright test e2e/qa-citizen.spec.ts --project=mobile`
(dopo aver tolto `.fixme` dal test che interessa).

## Riepilogo

| Gravità    | Cittadino | Console | Sito | Totale |
| ---------- | --------- | ------- | ---- | ------ |
| Bloccante  | 0         | 0       | 0    | 0      |
| Importante | 5         | 2       | 0    | 7      |
| Minore     | 4         | 1       | 2    | 7      |

Nessun bloccante riprodotto. Il caso più vicino è QA-04: la conseguenza sulla sospensione di
«quasi pronta» (sezione «Da verificare») registrerebbe una decisione che l'amministratore non
ha preso. Nei log del server, durante tutte le prove, non sono comparsi nomi, codici fiscali,
testi del cittadino o nomi di file. Le risposte d'errore non hanno mai mostrato stack o
dettagli interni.

---

## Importanti

### QA-01 · Il racconto iniziale accetta 2000 caratteri, il server ne accetta 1000

- **Area:** cittadino, passo «Cosa devi fare?».
- **Passi:** apri un link nuovo. Scrivi o detta un racconto tra 1001 e 2000 caratteri, poi
  premi «Continua». Con la voce bastano un paio di minuti.
- **Cosa succede:** `POST /api/c/:token/turn` risponde 400, «Scrivi un messaggio da 1 a 1000
  caratteri.» Il campo aveva accettato il testo senza contatore né avviso.
- **Cosa dovrebbe succedere:** il limite del campo coincide con quello del server, oppure il
  server accetta quanto promesso dal contratto.
- **Dove nasce:**
  - `apps/web/src/components/citizen/need-step.tsx:111` (`maxLength={2000}`).
  - Il contratto `IntakeTurn` ammette 2000 caratteri (`packages/contracts/src/index.ts:551`).
  - Ma `packages/api/src/citizen.ts:228-230` passa ogni turno di testo da
    `readConversationText`, cioè `ConversationRequest`, che ammette al massimo 1000
    caratteri (`packages/api/src/conversation-routes.ts:42-47`, `index.ts:458`).
- **Prova:** `qa-citizen.spec.ts`, «un racconto lungo che il campo accetta…».

### QA-02 · Dopo l'invio il cambio di lingua fallisce in silenzio

- **Area:** cittadino, pagina «Fatto. La pratica è allo sportello.».
- **Passi:** invia una pratica. Riapri il link, apri il menu lingua (`IT`) e scegli English.
- **Cosa succede:** `PUT /api/c/:token/language` risponde 409, «Il fascicolo è in revisione».
  La pagina resta in italiano e non mostra nessun messaggio. Chi ha compilato con l'aiuto di
  un familiare non può rileggere ricevuta e documenti da portare nella propria lingua.
- **Cosa dovrebbe succedere:** la lingua si cambia anche dopo l'invio, perché è una
  preferenza di lettura e non una modifica del fascicolo. In alternativa il menu non viene
  mostrato.
- **Dove nasce:** `packages/api/src/citizen.ts:446-449` usa `lockCase`, che chiama
  `mutableCitizen` (`citizen-link.ts:37-40`) e rifiuta ogni pratica inviata. Il menu resta
  visibile in ogni passo (`components/citizen/citizen-header.tsx:104-145`). L'errore finisce in
  `actionError`, che la pagina «Fatto» non mostra.
- **Prova:** `qa-citizen.spec.ts`, «dopo l'invio il cittadino può leggere la ricevuta…».

### QA-03 · Un 404 su un documento mostra «Link non valido» e fa dimenticare il link

- **Area:** cittadino, documenti, con due schede o con una rete lenta.
- **Passi (due schede):**
  1. Apri lo stesso link in due schede.
  2. Elimina un documento nella prima.
  3. Nella seconda, ancora aggiornata a prima, elimina lo stesso documento.
- **Passi (una scheda):**
  1. Torna sulla pagina dopo 15 secondi: parte la lettura di aggiornamento.
  2. Elimina un documento mentre quella lettura è ancora in viaggio.
  3. La risposta vecchia arriva dopo e il documento ricompare.
  4. Eliminarlo di nuovo dà 404.
  - Riprodotto in Playwright trattenendo 3 secondi la risposta di quella lettura.
- **Cosa succede:**
  - Tutta la pagina diventa «Link non valido. Controlla di aver copiato tutto il link, oppure
    chiedi allo sportello…», senza pulsante per riprovare.
  - `forgetCaseToken` toglie la pratica dall'elenco salvato sul telefono.
  - La pratica in realtà esiste ed è intatta.
- **Cosa dovrebbe succedere:** un 404 sul documento significa «documento già eliminato».
  Basta ricaricare la pratica. Una lettura partita prima di un'azione non deve sovrascriverne
  il risultato.
- **Dove nasce:**
  - `apps/web/src/lib/citizen/use-citizen-case.ts:221`: `run` tratta ogni `not_found` come
    pratica inesistente.
  - `citizen-app.tsx:87-91` dimentica il token.
  - La lettura non ha guardia d'ordine (`use-citizen-case.ts:155-172`). Il sondaggio
    (`:204-210`) e il ritorno visibile (`:188-199`) controllano `inFlight` solo alla
    partenza.
- **Prova:** `qa-citizen.spec.ts`, «eliminare un documento già eliminato altrove…».

### QA-04 · I parametri dell'organizzazione si sovrascrivono tra schede o amministratori

- **Area:** console, Impostazioni, «Parametri».
- **Passi:**
  1. Apri Impostazioni in due schede, oppure come due amministratori.
  2. Nella prima porta «Validità dei link» a 30 e salva.
  3. Nella seconda cambia solo «Conservazione dei fascicoli» e salva.
- **Cosa succede:** la validità dei link torna a 60. Il secondo salvataggio rimanda tutti i
  campi del modulo con i valori letti all'apertura. Non c'è nessun avviso di conflitto e il
  registro mostra due «settings.updated».
- **Cosa dovrebbe succedere:** si salvano solo i campi modificati, oppure il server rifiuta
  un modulo basato su una versione superata, come già accade per i fascicoli con
  `expectedUpdatedAt`.
- **Dove nasce:** `apps/web/src/components/console/admin/settings-section.tsx:136-177`
  costruisce `values` con tutti i campi, compresi `nearReadyMode` e i promemoria.
  `packages/api/src/routes/administration.ts:152-186` applica il PATCH senza controllo di
  versione.
- **Prova:** `qa-console.spec.ts`, «salvare un parametro non annulla quello salvato da
  un'altra scheda». Il test ripristina i valori.

### QA-05 · Il consenso al promemoria ISEE si perde tornando a modificare

- **Area:** cittadino, riepilogo.
- **Passi:**
  1. Su una pratica ISEE apri il riepilogo e spunta «Avvisami via email quando sarà il
     momento di rinnovare l'ISEE».
  2. Tocca «Modifica documenti», poi torna con «Vai al riepilogo».
- **Cosa succede:**
  - La casella è di nuovo vuota, mentre nome e cognome scritti sono rimasti.
  - Se il cittadino non se ne accorge, l'invio registra `renewalContactConsent: false`, il
    contrario di quanto aveva scelto.
  - Anche «Confermo…» si azzera, ma lì l'errore di validazione lo segnala.
- **Cosa dovrebbe succedere:** il consenso sopravvive come gli altri campi del riepilogo, nel
  `draft`.
- **Dove nasce:** `apps/web/src/components/citizen/review-step.tsx:205-213` usa una casella non
  controllata (`defaultChecked`). Il passo si rimonta a ogni cambio (`citizen-app.tsx:179`,
  `key={current}`), e il valore letto all'invio (`:84`) è quello rimontato.
- **Prova:** `qa-citizen.spec.ts`, «il consenso al promemoria di rinnovo sopravvive…».

### QA-06 · Un'email che il browser accetta e il server rifiuta dà un errore in italiano senza campo

- **Area:** cittadino, riepilogo (anche il modulo del pilota sul sito).
- **Passi:**
  1. Pratica in arabo, riepilogo.
  2. Email `ali@caf.it.`, con il punto finale: un errore di battitura comune. Vanno bene anche
     `mário@caf.it` o `mario..rossi@caf.it`.
  3. Spunta la conferma e invia.
- **Cosa succede:**
  - Il controllo del browser passa.
  - Il server risponde 400 e il cittadino arabo legge «Controlla i dati inseriti.» in
    italiano, senza indicazione del campo.
  - Lo stesso accade con un telefono oltre 30 caratteri o un nome oltre 80: i campi non hanno
    `maxLength`.
  - Sul sito, `POST /api/leads` con la stessa email dà lo stesso messaggio generico, senza
    evidenziare il campo.
- **Cosa dovrebbe succedere:** client e server usano la stessa regola. Il rifiuto, se arriva,
  indica il campo nella lingua del cittadino.
- **Dove nasce:**
  - `apps/web/src/lib/validation.ts:7`: la regex accetta ciò che `z.string().email()`
    rifiuta (`packages/contracts/src/index.ts:415`).
  - `review-step.tsx:168-190`: nessun `maxLength` sui campi del contatto.
  - L'errore di `body()` è un messaggio fisso in italiano.
  - `use-citizen-case.ts:226-230` mostra il `serverMessage` per ogni `bad_request`.
- **Prova:** `qa-citizen.spec.ts`, «un'email che il server rifiuta è segnalata sul campo…».

### QA-07 · «Segna comunque come pronta» non può mai riuscire, e l'errore incolpa un collega

- **Area:** console, fascicolo.
- **Passi:** apri una pratica inviata a cui mancano documenti obbligatori, premi «Segna come
  pronta» e poi, nel dialogo, «Segna comunque come pronta».
- **Cosa succede:**
  - Il server risponde 409, «Verifica tutte le voci obbligatorie prima di segnare il
    fascicolo pronto».
  - Il fascicolo invece mostra «La pratica è cambiata nel frattempo (un collega, il cittadino
    o un'analisi appena conclusa)…».
  - Il dialogo resta aperto con lo stesso pulsante, che fallirà sempre.
  - L'operatore pensa a un conflitto e riprova.
- **Cosa dovrebbe succedere:** il dialogo non offre un'azione che il server vieta. Al posto
  dell'invito, indica «Non serve» o «Verifica» sulle voci mancanti, oppure il server ammette
  davvero la forzatura. Un 409 di regola, diverso da un 409 di versione, mostra il proprio
  messaggio.
- **Dove nasce:**
  - `apps/web/src/components/console/dossier/dossier-view.tsx:966-1006` (dialogo).
  - `dossier-view.tsx:229-234`: ogni `conflict` diventa `CONFLICT_MESSAGE`.
  - `packages/api/src/operator.ts:421-434` (regola del server).
- **Prova:** `qa-console.spec.ts`, «“Segna comunque come pronta” non promette un'azione
  impossibile».

---

## Minori

### QA-08 · Lo stesso file caricato due volte diventa due documenti

- **Area:** cittadino, documenti.
- **Passi:** carica la stessa foto due volte sulla stessa voce, per esempio con un doppio
  tocco in galleria o un nuovo tentativo dopo una rete lenta con una chiave nuova.
- **Cosa succede:** due documenti identici, entrambi «analizzati». L'operatore li vede
  entrambi nel fascicolo e nel conteggio.
- **Cosa dovrebbe succedere:** il duplicato viene segnalato o scartato. Il server calcola già
  lo SHA-256 (`packages/api/src/citizen.ts:478`) ma non lo confronta con i documenti della
  pratica.
- **Prova:** `qa-citizen.spec.ts`, «lo stesso file caricato due volte…».

### QA-09 · «I tuoi dati» mostra l'errore di un tentativo precedente

- **Area:** cittadino, foglio privacy.
- **Passi:** senza rete tocca «Scarica la copia» e compare l'errore. Chiudi il foglio, torna
  online e riaprilo.
- **Cosa succede:** l'errore è ancora lì prima di qualsiasi azione. Lo stesso succede dopo un
  «Annulla» dal dialogo di cancellazione.
- **Dove nasce:** `apps/web/src/components/citizen/privacy-sheet.tsx:64`. Lo stato `error` non
  si azzera alla chiusura (`:134`, `onOpenChange`) né all'annullamento.
- **Prova:** `qa-citizen.spec.ts`, «riaprendo “I tuoi dati”…».

### QA-10 · Un PDF valido di 301 pagine viene descritto come illeggibile

- **Area:** cittadino, documenti.
- **Passi:** carica un PDF valido di 301 pagine. Uno da 300 passa.
- **Cosa succede:**
  - L'API risponde «Il PDF non può essere letto. Carica una copia valida.»
    (`unsupported_file`).
  - Il telefono mostra «Questo tipo di file non è supportato. Usa una foto (JPG, PNG) o un
    PDF.», ma era un PDF.
- **Cosa dovrebbe succedere:** il messaggio dice che le pagine sono troppe e invita a
  dividerlo.
- **Dove nasce:** `packages/api/assets/pdf-worker.cjs:39` (`pages > 300`) e
  `packages/api/src/pdf-pages.ts:12-13` (`invalid`).
- **Prova:** `qa-citizen.spec.ts`, «un PDF oltre il limite di pagine…».

### QA-11 · Il titolo della scheda resta in italiano

- **Area:** cittadino.
- **Passi:** apri una pratica in arabo.
- **Cosa succede:** `<html lang="ar" dir="rtl">` ma il titolo è «La tua pratica · Avanti».
  Lo screen reader lo legge con la voce araba, e il segnalibro è in italiano.
- **Dove nasce:** `apps/web/src/app/pratica/[token]/page.tsx:10` e
  `apps/web/src/app/s/[office]/page.tsx:7`. Nessuno aggiorna `document.title` con la lingua.
- **Prova:** `qa-citizen.spec.ts`, «il titolo della pagina segue la lingua del cittadino».

### QA-12 · La ricerca non trova «Cognome Nome»

- **Area:** console, coda e ⌘K.
- **Passi:** cerca «Zappacosta Ermenegildo» per una pratica di Ermenegildo Zappacosta.
- **Cosa succede:** nessun risultato. «Ermenegildo Zappacosta» o «Zappacosta» la trovano.
  Fallisce anche un doppio spazio, «Ugo Tester».
- **Dove nasce:** `packages/api/src/operator.ts:101-107` confronta la stringa intera con
  `firstName || ' ' || lastName`.
- **Prova:** `qa-console.spec.ts`, «la ricerca trova una pratica anche scrivendo cognome e
  nome».

### QA-13 · Senza JavaScript il fascicolo d'esempio in apertura è vuoto

- **Area:** sito, apertura (desktop).
- **Passi:** apri `/` con JavaScript disattivato, oppure con uno script che non arriva su una
  rete lenta.
- **Cosa succede:** il fascicolo d'esempio mostra solo barre grigie e caselle vuote. I valori
  («ISEE ordinario 2027», «1 conto Fineco»…) partono da `opacity-0` e li mostra un timer
  avviato da un IntersectionObserver. Con movimento ridotto invece si vede completo.
- **Dove nasce:** `apps/web/src/components/landing/intake-demo.tsx:206-220, 270-277`. Lo stato
  iniziale renderizzato dal server è quello «vuoto».
- **Prova:** `qa-landing.spec.ts`, «senza JavaScript › il fascicolo d'esempio…».

### QA-14 · Stampando le pagine del sito, le sezioni non ancora scorse sono bianche

- **Area:** sito: `/privacy`, `/sicurezza`, `/accessibilita`.
- **Passi:** apri `/privacy` e stampa, o salva in PDF, senza scorrere.
- **Cosa succede:** 4 sezioni su 5 hanno `opacity: 0` in stampa, perché lo stile «nascosto»
  iniettato non ha eccezioni per `print`. L'informativa privacy è proprio la pagina che un CAF
  stampa o archivia.
- **Dove nasce:** `apps/web/src/lib/site/reveal.ts:7-10, 27-32`. Non ci sono
  `@media print` né `beforeprint`.
- **Prova:** `qa-landing.spec.ts`, «stampando /privacy senza scorrere…».

---

## Da verificare (non riprodotti)

- **QA-04 può riattivare la sospensione di «quasi pronta».** Dedotto dal codice, non provato:
  serve un errore critico vero, cioè AI configurata e una valutazione idonea.
  - Il modulo invia sempre `nearReadyMode` letto all'apertura (`settings-section.tsx:164`).
  - Il server tratta `nearReadyMode: "visible"` su un'organizzazione sospesa come «decisione
    esplicita di riprendere»: azzera `nearReadySuspendedAt` e registra `near_ready.resumed`
    (`administration.ts:174-182`).
  - Un amministratore con Impostazioni aperta da prima della sospensione automatica
    (`near-ready.ts:467-490`) che salva un campo qualsiasi riattiverebbe il suggerimento e
    lascerebbe a registro una ripresa mai decisa.
  - Se confermato è **bloccante**: un'azione sbagliata registrata su un controllo di
    sicurezza dell'AI.
- **Stato `pending` unico nella conversazione.** `lib/citizen/conversation.ts:31,55`: un
  `load()` che finisce mentre un invio è in corso azzera `pending` e riabilita il campo prima
  della risposta. Non l'ho riprodotto in modo visibile.
- **Scheda della domanda senza `key` nel passo iniziale.** `components/citizen/need-step.tsx:101`
  e `question-card.tsx:53-54`: un errore locale potrebbe restare sulla domanda successiva. Non
  ho trovato un percorso che lo mostri.
- **Scorrimento animato nei cambi di pagina del sito.** Il server di sviluppo segnala
  «Detected `scroll-behavior: smooth` on the `<html>` element» alla navigazione client. La
  regola sta in `app/(site)/site.css:24`; Next chiede `data-scroll-behavior="smooth"` per non
  animare lo scorrimento in cima nelle transizioni. L'effetto visivo non l'ho misurato.
- **Separatore delle liste in arabo.** `review-step.tsx:113` unisce i nomi del nucleo con
  `", "`: in arabo si usa `، `. Con `Intl.ListFormat` sarebbe giusto. È un dettaglio di
  traduzione, non l'ho mostrato a un madrelingua.

## Cosa non ho potuto provare

- **Isolamento fra organizzazioni con due CAF reali.** Il seed ne crea uno solo, rifiuta un
  database con altre organizzazioni e PGlite non consente un secondo processo a server
  acceso. La matrice è coperta da `packages/api/src/pilot-security.test.ts`, che non ho
  rieseguito.
- **MFA completo** (attivazione, codici di recupero, reset da amministratore) e scadenza della
  sessione durante la configurazione MFA. Coperti da `e2e/console-mfa.spec.ts`.
- **Funzioni AI reali:** copilota, ⌘J con modello, trascrizione vocale, analisi documenti con
  modello, valutazione «quasi pronta». Senza chiave gira solo il fallback euristico.
- **Telefono vero:** tastiera aperta, rotazione, HEIC da fotocamera reale, Safari iOS. Ho
  usato l'emulazione touch di Chrome; HEIC e immagini grandi solo come file costruiti.
- **Visore documenti, palette ⌘K, «Prossima pratica»:** guidati solo in parte. I gestori dei
  tasti escludono i campi di testo e i dialoghi, e non ho trovato casi che sfuggano.

## Controlli fatti senza trovare problemi

Per non rifarli:

- **Rotazione del link:** dopo «Nuovo link» il vecchio token risponde 404 su tutte le rotte,
  file e cancellazione compresi.
- **Permessi:** come operatore, ogni rotta amministrativa provata risponde 403: operatori,
  parametri, sportelli, risposte rapide, assegnazione, cancellazione pratica, rapporti,
  stato. L'amministratore non può disattivarsi né declassarsi, e resta sempre un
  amministratore attivo.
- **Invio:** tre invii simultanei danno un 200 e due 409. Dopo l'invio le mutazioni del
  cittadino rispondono 409.
- **Errori dell'API:** id malformati, cursori falsi, multipart rotti, corpo da 3 MB, JSON non
  valido. Nessuno stack, nessun dettaglio interno, `requestId` sempre presente.
- **Sessione scaduta mentre si scrivono le note:** avviso chiaro, testo conservato.
- **Pagine pubbliche a 320 e 390 px:** nessuno scorrimento orizzontale. Lo stesso per il
  passo documenti in arabo a 320 px.
- **Log del server:** nessun dato personale, nemmeno con nomi, CF e note scritti apposta nelle
  prove.
