# Design e UX

Avanti ha tre pubblici con bisogni opposti: chi gestisce un CAF (landing), il cittadino (spesso
anziano, straniero o poco abituato ai moduli, quasi sempre da telefono) e l'operatore (desktop,
tante pratiche al giorno, ogni minuto conta). Il sistema visivo è unico, la densità no.

## Identità

Avanti si presenta come un oggetto da sportello, non come una startup: carta d'ufficio,
inchiostro blu del timbro, l'evidenziatore giallo con cui l'operatore segna ciò che conta.
Nessun gradiente, nessuna ombra a riposo e nessun filetto decorativo sul sito, nessuna illustrazione
generica, nessuna icona "AI" con scintille in primo piano: il prodotto si mostra com'è, con dati
inventati dichiarati.

### Marchio

Il segno è un **biglietto della coda** (il numero di carta che si prende allo sportello) con una
freccia che va avanti, ritagliata nel giallo evidenziatore. Il logotipo è «Avanti» in Bricolage
Grotesque bold, larghezza 92%, tracking −0.02em, accanto al segno a 28 px.

| Uso                          | File                                                                    |
| ---------------------------- | ----------------------------------------------------------------------- |
| Segno a colori (predefinito) | [`docs/brand/avanti-mark.svg`](brand/avanti-mark.svg)                   |
| Monocromo (fax, stampa b/n)  | [`docs/brand/avanti-mark-mono.svg`](brand/avanti-mark-mono.svg)         |
| Su fondo scuro               | [`docs/brand/avanti-mark-reversed.svg`](brand/avanti-mark-reversed.svg) |
| Nel codice                   | `components/brand/mark.ts` (tracciati), `logo.tsx`, `app/icon.svg`      |

Regole: area di rispetto pari a metà altezza del segno; minimo 16 px; la freccia è gialla solo
dentro il biglietto blu, su fondo scuro si usa la versione invertita. Il marchio non va mai accanto a loghi di enti pubblici: Avanti non è la PA e non è un CAF.

## Colori

Token semantici in `apps/web/src/app/globals.css`, esposti a Tailwind con `@theme inline`
(`bg-paper`, `text-ink-2`, `ring-line-field`…). Nessun componente usa esadecimali: il tema scuro
della console ridefinisce gli stessi nomi. Contrasti misurati (WCAG 2.2) sul fondo indicato.

| Token                  | Chiaro                            | Ruolo                                                     | Contrasto                     |
| ---------------------- | --------------------------------- | --------------------------------------------------------- | ----------------------------- |
| `paper`                | `#f7f8f6`                         | Sfondo: carta d'ufficio, fredda, non crema                | —                             |
| `surface` / `sunk`     | `#ffffff` / `#eef1f0`             | Schede; fasce e campi incassati                           | —                             |
| `ink`                  | `#141b2d`                         | Testo principale: inchiostro blu-nero                     | 16,9 su paper                 |
| `ink-2`                | `#485067`                         | Testo secondario, paragrafi lunghi                        | 7,1 su sunk                   |
| `ink-3`                | `#5d6477`                         | Note, didascalie, metadati                                | 5,5 su paper, 4,7 su folder   |
| `line` / `line-strong` | `#dde1e3` / `#c3c9cf`             | Righe e divisori decorativi                               | decorativi                    |
| `line-field`           | `#868d9b`                         | Bordo dei campi dei moduli (WCAG 1.4.11)                  | 3,3 su surface                |
| `stamp`                | `#2440b3`                         | Azioni primarie, link, stato attivo: il blu del timbro    | 8,0 su paper, 8,5 con bianco  |
| `stamp-wash`           | `#e9edfb`                         | Fondo di selezioni e proposte dell'AI                     | stamp sopra: 7,3              |
| `marker`               | `#ffe45c`                         | Evidenziatore: i fatti capiti dal testo; mai per il testo | ink sopra: 13,5               |
| `folder`               | `#dce6f2`                         | Superfici "lato operatore": l'azzurro della cartellina    | stamp sopra: 6,8              |
| `ok / warn / danger`   | `#1d7448` / `#9a5500` / `#b8322a` | Solo stato del fascicolo, mai decorativi                  | ≥ 4,9 sul rispettivo `*-wash` |
| `contrast`             | `#141b2d`                         | Fasce invertite (sezione operatori), tooltip, avatar      | bianco sopra: 16,9            |

**«Selezionato» ha un solo aspetto per area.** Scelta di un valore (lingua della demo, risposte
del cittadino): `stamp-wash` con anello `stamp` e spunta. Segmento o scheda attiva nella console:
`surface` con anello `line`. Il nero pieno non è uno stato di selezione.

**Documento mancante, un colore per area** (`components/ui/missing.ts`). Per l'operatore un
obbligatorio mancante blocca la pratica: `danger` dove si decide («Da guardare», «manca» nel
foglio DSU), non in ogni elenco: in «Documenti» del fascicolo è un anello tratteggiato da 16 px
con «Mancante» in `ink-3`, così il rosso compare una volta per pratica. Per il cittadino è un passo da fare, non un suo errore: `warn`. Le immagini del
prodotto sul sito seguono l'area che mostrano: il fascicolo dell'hero è dell'operatore, quindi
`danger-wash`.

Il tema scuro esiste solo per la console (vedi sotto). Landing e pagine del cittadino restano
chiare di proposito.

## Tipografia

**Bricolage Grotesque** per i titoli (assi `opsz` e `wdth` sul sito e nella console, solo peso
nelle pagine del cittadino) e **Atkinson Hyperlegible Next** per tutto il resto. Atkinson è stato
disegnato per lettori ipovedenti: distingue 0/O, 1/l/I, e regge bene a 16–18 px su schermi
economici. Noto Sans Bengali/Arabic si scaricano solo quando servono (`unicode-range`).
Atkinson Hyperlegible Mono solo per codici e tasti.

| Utility           | Dimensione                  | Uso                                         |
| ----------------- | --------------------------- | ------------------------------------------- |
| `type-hero`       | 46 → 96 px, interlinea 0,98 | Un solo titolo per pagina, nella landing    |
| `type-page`       | 38 → 60 px                  | Titoli delle pagine secondarie del sito     |
| `type-section`    | 32 → 52 px                  | Titolo di sezione                           |
| `type-subsection` | 28 → 40 px                  | Sezione minore o di chiusura                |
| `type-title`      | 24 px, semibold             | Titoli di scheda e di colonna               |
| `type-lead`       | 17 → 20 px, interlinea 1,55 | Paragrafo sotto un titolo di sezione        |
| `type-eyebrow`    | 13 px, maiuscoletto +0,06em | Solo console: il sito non ha etichette      |
| `text-base`       | 16 px                       | Testo corrente (cittadino: mai sotto 16 px) |
| `text-body-sm`    | 15 px                       | Righe dense della console                   |

Tracking ottico: Bricolage stringe già da sé ai corpi grandi (asse `opsz`), quindi i titoli
editoriali vanno da −0,008em verso −0,006em man mano che crescono, larghezza 96–98% e peso
650–660. Con −0,022em e larghezza 88% «rr», «fa» e «sc» si toccavano.

Sul sito pubblico la scala è più ampia e ha cinque passi, in `(site)/site.css`: `t-display`
(46 → 112 px, il titolo dell'hero), `t-head` (32 → 76 px, titoli di sezione e delle pagine
secondarie), `t-sub` (24 → 36 px, frasi e nomi grandi che non sono titoli), `t-lead` (19 → 24 px,
la frase sotto un titolo e le domande delle FAQ), `t-body` (17 → 19 px, il testo corrente, in
inchiostro pieno). Fuori scala solo la cifra del picco e la parola «Avanti» della chiusura.

Titoli con `text-wrap: balance`, paragrafi con `pretty`, al massimo ~65 caratteri per riga
(`max-w-2xl` per i lead). I lead centrati hanno `text-balance` e `max-w-[34rem]`: niente parola
orfana all'ultima riga.

**Apostrofo tipografico.** Nei testi italiani e francesi l'apostrofo tra due lettere è sempre ’
(mai `'` né `&apos;`), titoli compresi: a 52 px quello dritto quasi sparisce. Fanno eccezione i
codici e i valori, e le frasi del cittadino che il backend prova così come si digitano
(`intake-demo-samples.ts`: la pagina le disegna con ’). `lib/site/typography.test.ts` fallisce se
l'area del sito ne contiene uno dritto. Cifre che cambiano o si confrontano: `tabular`.

## Spaziature, griglia, forme

- Scala di Tailwind (4 px). Sito: una sola cornice `.frame` (margini `--site-margin`, 20 → 36 px,
  uguali a destra e a sinistra, header compreso; massimo 105 rem), griglia di 12 colonne, sezioni a
  112–160 px l'una dall'altra; le sezioni cambiano campo di colore invece di avere filetti.
- Raggi: `xs` 4 · `sm` 6 (pulsanti, campi) · `md` 10 · `lg` 16 (schede) · `xl` 22 (immagini del
  prodotto). Un elemento annidato ha un raggio minore del contenitore.
- Ombre: `shadow-raised` per schede su carta, `shadow-float` per ciò che sta sopra (fogli,
  menu), `shadow-dock` per le barre in basso. Sul sito nessuna ombra a riposo: le superfici si
  distinguono per campo di colore; le immagini del prodotto (`data-ui`) tengono i bordi di 1 px
  della console, come sono nel prodotto.
- Bersagli: 44 px sul sito e nella console da telefono, 56 px per le scelte del cittadino.

## Iconografia

Lucide, tratto 2 px, a 16 px nel testo denso e 20 px negli elenchi; colore `stamp` per spunte
ed elenchi, `marker` sulle fasce scure, colori di stato solo per lo stato. Un'icona accompagna
sempre una parola, tranne i controlli universali (menu, chiudi) che hanno un `aria-label`.
Niente icone di "magia" (scintille, bacchette) fuori dalle etichette che segnalano una proposta
dell'AI.

## Principi

1. **Una domanda alla volta.** Nel flusso cittadino ogni schermata chiede una cosa sola. Le
   scelte si toccano e inviano subito (niente "seleziona poi conferma"), target ≥ 56 px.
2. **Le sue parole prima del modulo.** Il cittadino può sempre scrivere a parole sue, anche a
   metà intervista. L'evidenziatore della landing racconta proprio questo.
3. **Cosa manca, prima di tutto.** Checklist ordinata per persona e con le voci da fare in
   cima; nella console prima i bloccanti, poi gli avvisi, poi il resto.
4. **Mai un vicolo cieco.** Ogni errore dice cosa fare: link scaduto → chiedi un nuovo link;
   foto troppo grande → la riduciamo noi, e se non riusciamo spieghiamo come rifarla.
5. **Trasparenza AI.** Il cittadino lo sa dall'inizio (art. 50 AI Act) e ogni risposta
   automatica è etichettata. L'operatore vede motore (AI/euristico) e certezza di ogni analisi.
6. **Movimento solo come risposta.** Un unico momento orchestrato (la demo della landing),
   per il resto solo transizioni che spiegano un cambiamento. Con `prefers-reduced-motion`
   restano solo dissolvenze brevi: niente scorrimenti, scale o cicli.

## Dettagli che contano

- Foto dal telefono ridimensionate nel browser (max 2400 px, JPEG 85%) prima dell'upload: il
  limite di 4 MB non diventa un problema per il cittadino.
- Upload con barra di avanzamento reale (XHR), errori per singolo file, più pagine per voce.
- Il link personale non finisce nel `Referer` (`referrer: no-referrer`) né nei motori di ricerca.
- Ripresa della pratica sullo stesso telefono riaprendo il QR dello sportello.
- Lingua cambiabile in ogni momento; arabo in RTL con icone direzionali specchiate.
- Console: filtri nell'URL (condivisibili), coda che si aggiorna da sola, note interne salvate
  all'uscita dal campo, visore documenti navigabile con le frecce.
- Fascicolo: il titolo è la persona (quaranta «ISEE ordinario» al giorno si distinguono dal
  nome), le azioni restano in una barra in alto mentre si scorre, «← Pratiche» torna alla coda
  con gli stessi filtri, gli stati della checklist stanno in colonna. La sessione scaduta è una
  barra attaccata al bordo superiore, mai una scheda sopra il contenuto.
- Cartello A4 stampabile per la sala d'attesa, con QR e titolo in otto lingue; QR a schermo
  intero per chi è seduto allo sportello.
- I fatti dedotti dal testo libero sono evidenziati e sempre modificabili.
- Il cittadino sa che può interrompere: i documenti restano salvati e il link è a portata.
- La revisione (e il suo cronometro) parte alla prima azione dell'operatore, non all'apertura.

## Tema scuro

Solo la console operatore segue l'impostazione scura del sistema: chi la usa tutto il giorno
ne beneficia. Pagine del cittadino e landing restano chiare di proposito (documenti, foto e
moduli si leggono meglio su carta). I colori si ridefiniscono tramite token semantici
(`contrast`/`on-contrast`, `on-stamp`, `scrim`, `chart-*`) sotto `:root.console`: nessun
componente conosce il tema. La coppia di colori del grafico è validata separatamente per lo
sfondo chiaro e per quello scuro.

## Prestazioni

- Nessuna libreria di validazione nel browser: le costanti condivise arrivano da
  `@avanti/contracts/constants` (senza zod); il server valida ogni richiesta con i contratti.
  Unica eccezione, il modulo del pilota sul sito: scarica il contratto `PilotLeadRequest` in un
  file a parte solo quando ci si scrive (primo focus), così browser e server rifiutano la stessa
  cosa sullo stesso campo (`lib/site/pilot-lead.ts`).
- Font di scrittura non latina scaricati solo se la pagina li usa (`unicode-range`).
- Niente `backdrop-filter` sulle barre fisse del flusso cittadino: costa sui telefoni economici.
- Le barre di avanzamento animano `transform`, non la larghezza.

## Motion

Il movimento risponde a qualcosa (un'azione, un'informazione che arriva) e non decora. Regole
per tutte le aree:

- **Solo `transform` e `opacity`.** Unica eccezione: il tratto dell'evidenziatore sul testo del
  cittadino nella demo (`background-size`), perché segue le righe a capo; dura 500 ms, una volta.
- **Curve** (`globals.css`): `--ease-out` per entrate, uscite e feedback; `--ease-drawer` per
  fogli e pannelli da un bordo; `--ease-in-out` per ciò che si sposta sullo schermo. Solo sul sito
  (`(site)/site.css`): `--ease-out-expo` per ciò che arriva una volta (reveal, hero). Mai
  `ease-in`.
- **Durate:** feedback 100–160 ms, menu e popover 150–250 ms, fogli 300–340 ms; sul sito i
  reveal 600–800 ms. Le uscite sono più rapide delle entrate.
- **Header del sito:** una barra semplice e opaca, senza sfocatura né filetto: compare (opacità)
  quando la pagina si muove e prende il colore del campo che comincia subito sotto di lei (il
  primo pixel sotto il suo bordo, letto dalla sua altezza vera). Le ancore e i campi a fuoco si
  fermano sotto la barra (`scroll-padding-top: var(--site-bar)` sulla pagina, nessun
  `scroll-mt` per sezione): dopo un clic nel menu la barra ha il colore della sezione scelta
  (`data-tone` sull'header, provato in `e2e/landing.spec.ts`). Sopra le sezioni
  `data-header="dark"` (operatori) diventa `contrast`, sopra `data-header="stamp"` (il picco, la
  chiusura) diventa `stamp`; le tinte si incrociano in 200 ms, con voci `on-contrast`, CTA
  `marker` e marchio invertito (biglietto bianco, freccia `stamp`). Solo per campi a tutta
  larghezza.
- **Menu mobile del sito:** foglio a tutto schermo sotto la barra (64 px), pagina bloccata e
  `inert`, voci in `font-display` 28 px alte 56 px; le voci salgono di 8 px con 40 ms tra l'una e
  l'altra (240 ms), la chiusura è una dissolvenza di 150 ms. In basso un solo tasto da 52 px e
  «Accedi» come link. Si chiude con Esc, con un clic su una voce e allargando la finestra.
- **Pressione:** i pulsanti scendono a `scale(0.98)` su `:active`; le pillole della lingua a 0,96.
  Gli hover (sollevamento di 2 px delle schede, freccia che avanza) solo dove c'è un puntatore:
  Tailwind 4 li mette già sotto `@media (hover: hover)`.
- **Movimento ridotto:** le entrate diventano dissolvenze di 150 ms, niente slittamenti, scale o
  cicli; la demo mostra subito il fascicolo finito; i reveal non nascondono nulla; i numeri non
  contano. Lo spinner continua a girare, più lento: è uno stato.
- **Prestazioni:** niente librerie di animazione. Reveal e conteggi con un solo
  IntersectionObserver per pagina; niente `backdrop-filter` sulle barre del cittadino.

Console e cittadino:

- Dialoghi: sul telefono un foglio che sale dal basso, da `sm` una scheda che compare al
  centro. I pannelli laterali (aiuto del cittadino, «Chiedi al fascicolo») scorrono dal bordo
  in cui stanno, specchiati in RTL. I menu crescono dal pulsante che li apre.
- Non animiamo ciò che l'operatore ripete decine di volte al giorno da tastiera: la ricerca
  ⌘K si apre di colpo, il visore cambia documento con le frecce senza transizioni.
- Un badge di stato si anima solo quando cambia (documento caricato, voce verificata), non
  all'apertura della pagina (`components/ui/use-changed.ts`).
- Passaggi del cittadino (`citizen.css`, caricato solo dal flusso del cittadino): il passo entra
  con una dissolvenza (`cz-step`, 180 ms) e i suoi blocchi salgono di 14 px uno dopo l'altro
  (`cz-in`, 420 ms, 55 ms tra l'uno e l'altro, al massimo sei: `rise(i)` in `motion.ts`). Il
  primo blocco (`rise(0)`, `cz-lcp`) sale senza partire trasparente e senza aspettare: è ciò che
  il telefono dipinge per primo (LCP); il passo che arriva già disegnato dal server non rifà la
  dissolvenza. Tornare indietro li fa scendere dall'alto (`--step-dir`). Verticale di proposito:
  uno slittamento laterale manda la pagina del telefono in scorrimento orizzontale per tutta la
  sua durata. Il contenitore che si anima sposta anche i figli `fixed`: le barre in basso dei
  passaggi vanno in un portale (`createPortal` su `body`) con `lang` e `dir` propri. Con
  movimento ridotto restano solo 150 ms di dissolvenza, senza ritardi.
- Conferme: `cz-pop` (460 ms, piccolo rimbalzo) con `cz-ring`, un anello che esce dal segno una
  volta sola (scala e opacità, colore da `--cz-ring-color`): la voce che diventa pronta. La
  pratica inviata è il biglietto che scende dall'header (FLIP, 420 ms) e il timbro `cz-stamp`
  (520 ms); senza un mozzicone da cui partire il biglietto entra con `cz-ticket` (640 ms, si
  assesta con una piccola rotazione) e il timbro arriva dopo 780 ms. Un segno che c'era già
  all'apertura non si anima (`useChanged`, e il biglietto di una pratica riaperta).
- Risposta toccata (C16): il tasto si riempie di `stamp-wash` con la spunta subito; lo spinner
  compare solo dopo 300 ms (`cz-late`); la bolla nuova arriva dal punto in cui c'era la parola
  toccata (FLIP, 280 ms, `transform` e un'opacità da 0,5) mentre la scheda nuova sale con
  `animate-rise`. Con movimento ridotto la bolla compare e basta.
- Fogli (`components/citizen/sheet.tsx`, `sheet-drag.ts`): sul telefono salgono dal bordo (340 ms,
  `--ease-drawer`) e seguono il dito 1:1 verso il basso dalla maniglia o dal titolo, mai dal
  contenuto che scorre; al rilascio si chiudono per distanza (> 110 px) o velocità (> 0,6 px/ms),
  altrimenti tornano su con una molla di 320 ms; verso l'alto la resistenza è 1/6. Niente
  render per movimento: la `transform` si scrive sull'elemento. Da `sm` il foglio è una scheda al
  centro e non si trascina. Il pannello dell'assistente si chiude allo stesso modo dalla barra del
  titolo.
- Caricamento foto: la miniatura è la foto scattata (URL locale, revocato a fine caricamento)
  sotto un velo che si alza con l'avanzamento, poi uno spinner mentre Avanti la legge; PDF e HEIC
  mostrano l'icona del file.
- Console: niente entrate di pagina, transizioni di colore a 100 ms su voci e righe. La barra
  delle azioni in basso del telefono non entra: è parte della pagina. I tooltip compaiono dopo
  500 ms con una dissolvenza (poi 300 ms per passare da uno all'altro). Tutto il
  resto sotto 200 ms. Le classi stanno in `components/console/motion.css` (importato dalla
  shell, non in `globals.css`): `console-viewer` fa entrare il visore dal bordo destro in 200 ms
  (e si chiude di colpo: il contenuto segue l’URL, già vuoto), `console-arrive` fa salire di 4 px una conferma o un errore appena arrivati.
  Con movimento ridotto restano dissolvenze di 120 ms. La barra di avanzamento dei documenti
  nella coda anima `scaleX`, non la larghezza.

**Compila** (`/console/pratiche/[id]/compila`, `components/console/workbench`). La DSU si scrive in un
altro programma, quindi la pagina è fatta per essere lasciata e ripresa cento volte: il campo da fare è
sempre nello stesso punto, sul biglietto di «Avanti!» (il quadro al posto del numero, il valore al posto
del nome), con un solo tasto pieno che chiama il prossimo. Sotto, il modello intero: un quadro aperto,
gli altri una riga con quanti campi sono fatti, quanti mancano (anello tratteggiato, `danger`) e quanti
sono da controllare (triangolo, `warn`). Un dubbio resta un dubbio anche dopo la copia: il triangolo non
diventa una spunta. Niente si anima tra un campo e l'altro (si ripete decine di volte per pratica).
Da 56 rem il documento ha il suo riquadro; sotto, o nella finestra in primo piano, prende il posto
dell'elenco quando il campo si legge lì.

Sito pubblico (`app/(site)/site.css`, caricato solo lì):

**Coreografia dell'hero**, ritardi di partenza: titolo e frase sono già lì al primo disegno
(sono l'LCP: un'entrata da opacità 0 lo ritardava di mezzo secondo sul telefono) ·
evidenziatore sotto «pronto.» 200 (500 ms) · CTA 160 · fatti 220 · palco 280. Il palco blu sale
di 64 px e il suo contenuto si assesta da una scala di 1,06 (1,1–1,3 s, `--ease-out-expo`), ma
l'opacità ha un orologio suo da 240 ms (`--ease-out`): il blu è pieno mentre sale, mai slavato
sulla carta. È la mossa firma, fatta solo di `transform` e `opacity` (una tendina con
`clip-path` ridipingerebbe tutto il palco a ogni frame). Con movimento ridotto è una
dissolvenza di 150 ms senza ritardi.

**Sotto la piega, un movimento per sezione.** Salgono (`data-reveal`) solo i titoli di sezione e
i frammenti del prodotto; paragrafi, calendario, modulo e righe delle pagine secondarie compaiono
solo in opacità (`data-reveal="fade"`, 300 ms); FAQ e footer sono già lì. Un solo momento
orchestrato per sezione: i quattro campi uno dopo l'altro (80 ms), le parti della console, la
cifra del picco. In stampa tutto è visibile e fermo, l'header non è fisso.

| Classe / attributo                     | Cosa fa                                                                                                                                           |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hero-in` + `--d`                      | Entrata al caricamento, da CSS (non aspetta l'idratazione), 700 ms                                                                                |
| `t-hero`                               | Titolo dell'hero accanto al palco da 900 px, misurato sulla sua colonna                                                                           |
| `stage-open` / `stage-settle`          | Il palco dell'hero sale; il suo contenuto si assesta dalla scala 1,06                                                                             |
| `marker-draw`                          | Evidenziatore tracciato sotto una parola di un titolo (`scaleX`)                                                                                  |
| `data-reveal`                          | Sale di 22 px e compare quando entra in vista, una volta (`--reveal-delay`)                                                                       |
| `data-reveal="stagger"`                | Lo stesso per i figli, 80 ms l'uno dall'altro (massimo 300 ms)                                                                                    |
| `data-reveal="fade"`                   | Compare solo in opacità (300 ms): il testo che segue un titolo                                                                                    |
| `data-demo="static"`                   | La demo prima di React: finita nell'HTML, disegnata vuota, finita da sé a 8 s                                                                     |
| `peak-range`                           | Il cursore del picco: binario 6 px, pomello `marker` 24 px, 44 px di tocco                                                                        |
| `call-word`                            | «Avanti» della chiusura, misurato sulla cornice: la riempie da bordo a bordo                                                                      |
| `ticket` / `ticket-btn` / `ticket-dot` | Il biglietto ritagliato: campo, pulsante, punto elenco (vedi Landing). Stanno in `components/brand/ticket.css`, condiviso con console e cittadino |
| `coupon-stub` / `coupon-body`          | Le due metà del tagliando del pilota, ognuna con mezza tacca                                                                                      |
| `stage-cut`                            | La tacca del biglietto ritagliata nel bordo sinistro del palco dell'hero                                                                          |
| `flow-dot` / `flow-pulse`              | Passaggio cittadino → fascicolo: un punto per fatto, freccia Avanti                                                                               |
| `land-flash`                           | La riga del fascicolo che riceve un fatto lampeggia di giallo                                                                                     |
| `stamp-press` / `tick-in`              | Timbro premuto con piccolo rimbalzo; spunta che compare in scala                                                                                  |
| `field-card`                           | Nei quattro campi la scheda sale di 6 px sotto il puntatore (150 ms)                                                                              |
| `swap` + `data-off`                    | Le parti della console si scambiano: dissolvenza di 300 ms e 10 px di salita                                                                      |
| `call-band`                            | La chiusura: campo e parola si scambiano i colori a hover e focus                                                                                 |
| `menu-sheet` / `menu-item`             | Menu mobile: dissolvenza 150 ms, voci che salgono di 8 px (40 ms l'una)                                                                           |

I reveal partono dopo l'idratazione (`lib/site/reveal.ts`): un attributo aggiunto prima
all'HTML del server è un errore di idratazione. Quello che è già a schermo viene segnato come
visto subito e non lampeggia; solo ciò che sta sotto la piega parte nascosto (solo a schermo,
mai in stampa), e qualunque intersezione lo rivela (soglia 0: un elenco lungo non resta mai
vuoto).

La demo dell'hero arriva finita nell'HTML: senza JavaScript (`<noscript>`) si vede finita
subito; con gli script parte dall'inizio appena React c'è, e se gli script non arrivano si
completa da sola dopo 8 s. Il suo schema si dispone con una container query (`@container`, due
colonne da 34 rem di larghezza propria), non con la larghezza della finestra.

## Pattern di componenti

Riutilizzabili dalla console e dalle pagine del cittadino con gli stessi token; i componenti
del sito stanno in `components/landing`, gli oggetti di brand in `components/brand`.

| Pattern               | Dove                                                          | Regola                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --------------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Titolo + frase        | sezioni del sito, `PageHero`                                  | Niente etichetta sopra il titolo: il titolo dice cosa c'è (`t-head`), la frase sta all'altro capo della stessa riga (colonne 9–12, `t-lead`); un solo `h1` per pagina                                                                                                                                                                                                                                                        |
| Fascia di chiusura    | `PageCta`, chiusura della landing                             | Campo `stamp` a tutta larghezza con le due tacche del biglietto ai lati; nella landing tutta la fascia è un link verso `#pilota` (freccia →, non ↗) e «Avanti» in `marker` la riempie da bordo a bordo della cornice (`call-word`)                                                                                                                                                                                           |
| Righe con titolo      | `RuleList`: sicurezza e accessibilità                         | Titolo nella metà sinistra, testo intero a destra sulla stessa riga; righe separate dallo spazio, niente numeri né filetti                                                                                                                                                                                                                                                                                                   |
| Quattro campi         | «Prima dello sportello»                                       | Quattro campi di colore affiancati (marker, stamp, folder, contrast) con la stessa pratica un passo più avanti in ognuno; la frase in basso comincia con la parola d'ordine (Prima, Poi, Infine)                                                                                                                                                                                                                             |
| Immagine del prodotto | `IntakeDemo`, `OperatorShowcase`, `HowItWorks`, `ActivityLog` | Frammento della schermata vera con radice `data-ui`: bordi di 1 px e raggio 10–14 px della console, nessuna ombra; «Dati inventati» detto in pagina; controlli disegnati `aria-hidden`                                                                                                                                                                                                                                       |
| Parti della console   | «Cosa vede l'operatore»                                       | I nomi delle parti in `t-sub` (attivo in `on-contrast`, gli altri al 55%: 5,6:1); scegliendo un nome la parte si posa sul biglietto, che cambia colore                                                                                                                                                                                                                                                                       |
| Timbro                | `Stamp`                                                       | Maiuscolo, bordo 2,5 px, ruotato −7°/−9°, `mix-blend-multiply`; solo per uno stato vero (consegnato, ricevuta) o una regola («decide l'operatore»)                                                                                                                                                                                                                                                                           |
| Biglietto della coda  | `QueueTicket`                                                 | Forma del logo con le tacche ritagliate (maschera, raggio 8 px): buca davvero qualunque fondo; l'ombra è un `drop-shadow` del contenitore; decorativo                                                                                                                                                                                                                                                                        |
| Casella da spuntare   | «Prima di trattare dati reali»                                | Vuota quando la cosa va ancora fatta: non disegnare spunte per impegni futuri                                                                                                                                                                                                                                                                                                                                                |
| CTA ripetuta          | hero, chiusura, header, menu, invio del modulo                | Sempre verso `#pilota`, un solo verbo e la freccia («Parliamo del pilota», mai «ISEE», «Parliamone», «Candida»). Il «non impegna» sta nella nota sotto il tasto. Ha la forma del biglietto (`ticket-btn`)                                                                                                                                                                                                                    |
| Header                | `SiteHeader`                                                  | Barra opaca che compare scorrendo (opacità) e prende il colore del campo sotto; voci nell'ordine della pagina, centrate sulla pagina da xl (tra lg e xl in fila con marchio e azioni, che non vanno mai a capo); sezione attiva con `aria-current="location"`; sul telefono il marchio, la CTA e il menu (sotto 400 px il marchio senza scritta). Nessuna barra fissa in basso: coprirebbe il contenuto                      |
| Frecce                | ovunque                                                       | → (`ArrowRight`, avanza di 2 px all'hover) per andare dentro Avanti, anche «Nel dettaglio» (ruota di 90° da aperto); ↗ solo per i link esterni. Niente ›, ↳                                                                                                                                                                                                                                                                  |
| FAQ                   | `details` nativo con `name="faq"`                             | Piastrelle `sunk` (raggio 14 px), una aperta alla volta; aperta diventa `stamp` con testo `on-stamp`; il + è fatto di due barre di 3 px e una ruota di 90°; titolo `sticky` a sinistra                                                                                                                                                                                                                                       |
| Numeri con fonte      | «Quante DSU fate in un anno?»                                 | La cifra è del visitatore: DSU dell'anno × 71% (INPS), ricalcolata a ogni movimento del cursore; il server scrive quella per 1200; fonti linkate accanto, «non è una previsione» detto in pagina. La didascalia sta sempre sotto la cifra (`min-width: 4ch`); il valore del cursore a 20 px nella faccia di testo, gli estremi a 13 px; un solo annuncio per passo (`aria-valuetext` con le due cifre, nessuna regione viva) |
| Focus                 | globale                                                       | Contorno `stamp` di 2 px a 2 px di distanza; su fondo scuro `outline-marker`                                                                                                                                                                                                                                                                                                                                                 |

### Cittadino

Un'app, non un sito: un compito per schermo, l'azione principale sotto il pollice, nessun
paragrafo che ripete il titolo. Dal 30 novembre 2026 sta sulla stessa carta del sito e della
console (revisione di dicembre, C2–C16, T1, T2, idea C): niente ombre a riposo, un solo
biglietto come primaria, una scala di raggi.

**Carta piatta.** Le schede posano sulla carta: `bg-surface` con anello `line`; ciò che aspetta
un tocco (la scheda della domanda, «Ho capito così», la voce da caricare) ha l'anello
`line-strong`: la profondità la fa il peso del bordo, non un'ombra. L'ombra resta solo a ciò che
sta sopra il contenuto: fogli e menu (`shadow-float`), il composer fisso e la sua pillola
(`shadow-float`), le barre in basso (`shadow-dock`). Niente bagliori colorati, niente piastrelle
con icona.

**Raggi** (`citizen.css`): 12 per i tasti da toccare (48–56 px, `rounded-(--radius-touch)`), 16
per le schede (`rounded-lg`), 24 per i fogli dal basso (`rounded-t-(--radius-sheet)`), pillola
per chip, composer e controlli dell'header. Nessun valore libero.

**Il biglietto del cittadino** (`components/citizen/ticket.tsx`, `ticket-sheet.tsx`). Allo
sportello il numero si prende all'inizio e si tiene in mano: qui pure.

- **Mozzicone nell'header**, dal primo passo dopo «Inizia» fino all'invio, all'inizio della riga
  dei passi: 28 px a schermo, 44 al dito. Dice il numero come lo chiama «Avanti!» nella console
  (iniziale dello sportello e ultime tre cifre del codice, «M 017»: stessa regola,
  `lib/citizen/ticket.test.ts` le tiene insieme) e, da quando c'è la lista, i documenti pronti
  su quelli obbligatori («2/7»). Nome accessibile: «Il tuo biglietto, numero M 017. 2 di 7
  pronti». Accanto al biglietto un passo già fatto si dice con la sola spunta sotto i 430 px.
- **Foglio del biglietto**: il pass intero (sportello e organizzazione, numero, «Il tuo codice»
  in Atkinson Mono `dir="ltr"` su una riga anche a 320 px, perforazione con le due tacche,
  pratica), poi «A che punto sei» con i quattro passi come li vede il server (fatto, adesso, da
  fare; «0 di 7 pronti» sotto «Documenti») e la scadenza del link con «Copia il link».
- **All'invio** lo stesso biglietto scende dall'header al centro dello schermo (FLIP, 420 ms
  `--ease-in-out`, solo `transform`) e riceve il timbro «Consegnata» (`cz-stamp`, 520 ms, 460 ms
  dopo): è la conferma, al posto della spunta verde. Il timbro è nel giallo `marker` sul blu
  (6,6:1), ruotato di −8°, nella lingua del caso; il titolo «Fatto. La pratica è allo sportello.»
  lo dice in parole. Riaprendo la pagina il biglietto e il timbro sono già lì; con movimento
  ridotto niente volo e timbro già posato.
- Dati usati, solo quelli che il caso ha (`CitizenCase`): `reference`, `office.name`,
  `organization.name`, `practice.name`, `step`, `checklist` e `documents` (per i conteggi),
  `expiresAt`. Senza sportello il numero è solo cifre; senza pratica la seconda metà dice
  «Esigenza».

| Pattern                  | Dove                                    | Regola                                                                                                                                                                                                                                                                                         |
| ------------------------ | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Primaria                 | ogni schermo                            | Una sola per schermo ed è il biglietto (`ticket-btn` di `components/brand/ticket.css`, tacche da 6 px, 56 px, raggio 12): «Inizia», «Sì, è giusto», «Conferma il nucleo», «Continua», «Vai al riepilogo» quando non manca nulla, «Invia allo sportello». Sì/No restano tasti di scelta         |
| Barra d'azione in basso  | sportello («Inizia»), documenti         | `fixed`, `shadow-dock`, safe area; dentro il `<form>` se invia; il consenso sta nella barra sopra il tasto che sblocca (casella quadrata da 22 px, raggio 6); sotto 640 px d'altezza solo il tasto                                                                                             |
| Controlli dell'header    | aiuto, lingua                           | Pillole piene (`bg-stamp-wash` / `bg-sunk`) alte 44 px, scendono a 0,96; padding superiore con `safe-area-inset-top`                                                                                                                                                                           |
| Header                   | dal QR dello sportello all'invio        | Uno solo: nome del CAF su due righe al massimo e sede, poi «Aiuto» e lingua dove servono; filetto `line` sotto, non un'ombra. Avanti firma in fondo alla pagina, accanto a «I tuoi dati e la privacy» (marchio e «Avanti» a 13 px): lo sportello è del CAF                                     |
| Avanzamento              | header dei passaggi                     | Il mozzicone del biglietto, poi tre segmenti con `scale-x` da `origin-left` (`rtl:origin-right`), verdi i passi fatti; quello attivo si riempie in proporzione; nessuna seconda barra nel passo; sotto 640 px d'altezza senza etichette                                                        |
| Domande che mancano      | conversazione                           | Mai un intervallo: oltre cinque l'argomento («Ora: Casa»), sotto il minimo certo («Ancora almeno 3 domande»), poi «Ancora circa 2 domande», «Ultima domanda» (`remainingText`)                                                                                                                 |
| Scelta a pillola         | lingua, ruolo della persona             | `stamp-wash` + anello `stamp` + spunta, mai nero pieno né ombra; nessuna preselezione; la pillola della lingua tiene la direzione della pagina, il nome in `<bdi lang>`                                                                                                                        |
| Voce della checklist     | documenti                               | Segno tondo da 32 px (tratteggiato da fare, pieno `ok` pronto, `warn` da rivedere) in riga con il titolo e lo stato («Da caricare» in `warn`); la descrizione sempre intera, con «Dove lo trovo» in fondo alla stessa riga; i due tasti di caricamento dividono una riga e vanno a capo interi |
| Documenti, testa         | documenti                               | «0 di 7 pronti» in parole a 15 px `tabular` sotto il titolo, `ok` con la spunta quando tutto è pronto: la sola barra è il segmento dell'header                                                                                                                                                 |
| Consigli per la foto     | documenti                               | Sotto la prima voce da fare (così quella voce sta nel primo schermo anche a 320×568), aperti finché non c'è nessun documento, poi una riga da 48 px; con tutto pronto scendono prima di «Carica un altro documento»                                                                            |
| Caricamento              | voce della checklist                    | Sul telefono «Scatta una foto» `tinted` e «Scegli un file» neutro, alti 48 px; col mouse «Carica»; sulle voci pronte il link «Aggiungi una pagina»                                                                                                                                             |
| Mancanti da portare      | riepilogo e inviata                     | Le stesse caselle vuote da 18 px (raggio 4, bordo `line-field`) in «Cosa manca» e «Porta anche questi»: sono cose da fare, non scelte. La persona su una riga sua a 13 px `ink-3`                                                                                                              |
| Bolla del cittadino      | conversazione, aiuto, «Cosa devi fare?» | `bg-stamp`, angolo d'origine stretto (`rounded-ee-md`); la domanda è una didascalia di una riga, la risposta 17 px semibold; in bolla solo l'ultimo scambio, il resto in «Le tue risposte»; la frase del cittadino resta anche se Avanti non capisce                                           |
| Domanda una volta        | conversazione                           | La domanda si legge solo nel titolo della scheda: la bolla dell'assistente che l'ha posta tiene solo ciò che ha detto in più (`besidePrompt`) e sparisce se era solo la domanda; parole diverse del modello restano intere                                                                     |
| Foglio                   | dialoghi sul telefono                   | Maniglia di 40 × 6 px, raggio 24 px, trascinabile verso il basso (vedi Motion); argomenti separati da filetti; alla chiusura il focus torna a chi l'ha aperto anche se il foglio è stato scaricato al primo tocco (`useReturnFocus`)                                                           |
| Icona di riga            | sportello, inviata, privacy, esempi     | 20 px in `ink-3` (in `ok` nella privacy) accanto alla frase, senza fondo: le piastrelle da 40 px non ci sono più                                                                                                                                                                               |
| Riepilogo                | invio                                   | Etichetta sopra e valore sotto, come la console, e «Modifica» in fondo alla riga                                                                                                                                                                                                               |
| Scelta con segno         | domande                                 | Cerchio a inizio riga che si riempie con la spunta (`aria-pressed`); Sì/No sono due tasti affiancati alti 64 px; più risposte: casella                                                                                                                                                         |
| Spiegazioni dopo i tasti | domande                                 | «Perché te lo chiediamo» e «Chiedi all'assistente» stanno sotto le risposte: il pollice arriva prima ai tasti                                                                                                                                                                                  |
| Gruppi dei documenti     | documenti                               | Per dove si trovano: «Di solito li hai in casa», «Da chiedere», «Se ce li hai» (chiuso). Lo stesso foglio per più persone o conti è una scheda sola: una spiegazione, poi una riga con tasti da 44 px a testa                                                                                  |
| Aggiungili tutti insieme | documenti                               | Prima scheda e unico biglietto finché manca qualcosa; dopo la prima foto il tasto dice «Fotografa il prossimo». I file arrivano in «da sistemare»                                                                                                                                              |
| Da sistemare             | documenti                               | Bordo tratteggiato `stamp`, mai spunta né verde: una proposta non è una risposta. Dice da dove viene, poi «Sì, è questo» o «No, è un altro»; senza indizi «Che documento è?» o «Di chi è?», scelte da 56 px                                                                                    |
| Foto in arrivo           | documenti                               | Miniatura reale con velo e avanzamento, vedi Motion                                                                                                                                                                                                                                            |
| Composer                 | conversazione                           | Fissa sotto il pollice; con una scheda attiva è una pillola da 48 px che si apre al tocco (sotto 360 px «Scrivi qui…», stesso nome accessibile); dopo un turno l'ultimo tasto della scheda si ferma sopra di lei (`--citizen-dock`, `scroll-padding-bottom`)                                   |
| «Ho capito così»         | conversazione                           | X da 32 px in un bersaglio da 44, tutte uguali a riposo, anello solo con la tastiera; domande a 15 px `ink-2`, risposte a 17 px semibold; sotto 640 px d'altezza la riga di spiegazione resta solo ai lettori di schermo                                                                       |
| Riga dell'assistente     | prima di «Ho capito così»               | Una riga sola («Ecco cosa ho capito: controlla qui sotto.»): i dati stanno solo nella scheda                                                                                                                                                                                                   |
| Testo misto              | tutto il flusso in arabo                | Termini italiani nelle frasi tradotte isolati con `<Bidi>` (parentesi comprese, su una riga se corti); valori di `format()` tra FSI/PDI; citazioni del cittadino su una riga propria con `dir="auto"`                                                                                          |
| Voce appena pronta       | documenti                               | Resta dov'è (ordine congelato per la visita) con la spunta `cz-pop`; la spiegazione resta 1,2 s e sfuma in 200 ms, poi la scheda si compatta                                                                                                                                                   |
| «I tuoi dati»            | foglio della privacy                    | In testa chi li vede e fino a quando, subito sotto «Scarica la copia» e «Cancella», il resto in `details` chiusi                                                                                                                                                                               |
| Pagina che arriva        | `/pratica` resa dal server              | Leggibile subito ma `inert` finché React non parte: dopo 400 ms una linea `stamp` di 3 px corre lungo il bordo alto (più lenta con movimento ridotto) e un `role="status"` fuori dalla pagina inerte dice «Caricamento…»; spariscono all'idratazione; dopo 12 s l'avviso «Ricarica»            |

### Console

Il riferimento è Linear: tante pratiche al giorno, la gerarchia la fa il peso, non il colore.

**Stile: il foglio nella cornice** («framed-sheet», estratto con Taste Skill v2.1.5,
`draw.mjs --app --kind support --screens list,detail,inbox --keep palette,type`, seme
73394948; palette e caratteri di Avanti tenuti). La console è un tavolo d’ufficio: la cornice
(barra laterale) è la carta, il lavoro sta su un foglio bianco.

- **Cornice e foglio.** La barra laterale sta su `paper` senza filetto; il contenuto (`main`) è
  un foglio `surface` staccato 8 px dal bordo destro, alto e basso della finestra, raggio 16,
  bordo 1 px `line`, nessuna ombra, `overflow-clip` (gli angoli tagliano le barre sticky senza
  fare del foglio un contenitore che scorre). Sul telefono il foglio è lo schermo e la barra in
  alto è sulla carta. Tre livelli al massimo: cornice, foglio, pannello.
- **Pannello** (`Panel` / `PANEL` in `components/ui/panel.tsx`): `rounded-md border border-line
bg-surface`, raggio 10, padding 20, testata `px-5 py-4` con il titolo a 16–18 px peso 600 in
  Atkinson. Mai un anello (`ring-1` è un’ombra e si legge come scheda sollevata) né
  `shadow-raised`: le ombre restano a ciò che galleggia (menu, dialoghi, palette, barra della
  selezione). Dentro un pannello si raggruppa con filetti o con un passo di tono (`sunk`).
- **Colore.** Niente colore sulla cornice: il blu del timbro sta sui dati (la barra dei
  documenti, il conteggio delle pratiche da revisionare), sull’unica primaria piena e sui link;
  i colori di stato solo sullo stato. Sotto il 3% dei pixel.
- **Numeri.** Nella faccia di testo, `tabular`, mai in Bricolage (che resta ai titoli `h1`). Il
  numero che risponde alla domanda della schermata a 30 px, i fratelli a 24, l’etichetta sopra a
  13 px `ink-3`. Zero stampato «0», mancante «—» piccolo e grigio.
- **Ritmo.** Un solo passo: 16 px tra blocchi vicini, 24 tra colonne e tra i blocchi del
  fascicolo, 32 tra sezioni. Controlli nelle righe di titolo e di filtro alti 32 px. Raggi:
  foglio 16, pannelli 10, controlli 6, pillole tonde.
- **Ogni schermata risponde a una domanda con il blocco più grande.** Coda: «quale pratica apro
  adesso?» (la tabella, con il ritardo sotto il titolo). Fascicolo: «cosa separa questa pratica
  da “pronta”?» («Da guardare» prima del copilota). Visore: «questo file è quello giusto, e lo
  verifico?» (anteprima e decisione affiancate).

| Pattern                 | Dove                          | Regola                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ----------------------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Barra laterale          | `ConsoleShell`                | Sulla carta (`paper`), senza filetto né colore: 14 rem, voci alte 32 px in `text-sm`; l’attiva è la pillola `bg-sunk` con testo e icona `ink`, le altre icone `ink-3`. «Nuova pratica» e «Cerca» sono controlli neutri da 32 px (bianco con bordo): la primaria piena è della pagina                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Schede di stato         | coda                          | Schede sottolineate su un filetto di 1 px che attraversa il foglio, 20 px l’una dall’altra, su una riga sola da 1024 px: l’attiva ha 2 px `ink` sotto e il testo semibold, le altre `ink-2`. Il conteggio è grigio `tabular` (uno scheletro di 20×14 mentre carica); solo «Da revisionare» con pratiche ha il numero in una pillola `stamp`. L’ordinamento è il quarto controllo della riga dei filtri («Più recenti prima»), non in fondo alle schede                                                                                                                                                                                                                                                                                                          |
| Riga della coda         | coda                          | 56 px (72 sul telefono), sempre due righe: nome a 15 px semibold (colonna di almeno 280 px da `xl`, nessun badge accanto), poi metadati a 13 px `ink-3` su una riga sola (`flex-nowrap`): codice, lingua, l'attesa sempre corta, orologio e «3 g» («oggi» il primo giorno); oltre soglia l'orologio e la cifra sono `warn`. Sul telefono la prima riga ha anche «Da guardare» e la seconda «1/7»                                                                                                                                                                                                                                                                                                                                                                |
| Da guardare             | coda                          | Un dato per riga e al massimo un segno rosso: un punto `danger` da 6 px con «5 bloccanti» in `ink`, poi «+3 avvisi» in `ink-3`. L'AI è una parola solo quando cambia cosa aprire («Quasi pronta», «Revisione rapida», con `CheckCheck` `ok`) o quando il cittadino ha scritto; il conto dei suoi punti sta nel tooltip, che dice da dove viene ogni numero                                                                                                                                                                                                                                                                                                                                                                                                      |
| Filtri sul telefono     | coda                          | Sotto `md` una riga sola: ricerca (40 px) e «Filtri · n», che apre un foglio con i tre filtri e l’ordinamento. Le schede di stato diventano chip che vanno a capo (attivo `bg-sunk`, gli altri con bordo): una riga che scorre di lato nasconde le ultime dietro il bordo                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Titolo di pagina        | `PageHeader`, fascicolo       | Un nome a 24 px (leading 32), peso 650, tracking −0,01em: tipo da applicazione, non da sito. Sotto, a 14 px `ink-3`, il fatto della schermata (nella coda il ritardo oltre i 2 giorni lavorativi e l’ora dell’ultimo aggiornamento), mai istruzioni sull’interfaccia                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Larghezze               | `PageContainer`               | Dentro il foglio, 32 px di margine (`lg:px-8`, 24 in alto). `wide` corre fino al bordo del foglio a 1440 (1144 px di contenuto, al massimo 1216 su schermi più larghi) per tabelle, metriche, rapporto e stato; `form` resta a 720 px. Il fascicolo usa la stessa misura con la sua colonna dei dettagli                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Indice delle sezioni    | impostazioni                  | Segmenti alti 32 px in una fascia fissa sotto il titolo (`SettingsNav`): l'attivo è `surface` con anello `line` e segue lo scorrimento (scroll-spy); sul telefono la fascia scorre di lato con una sfumatura di 24 px. Ancore e campi a fuoco si fermano sotto la fascia (`scroll-padding-top` della pagina)                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Salvataggio             | impostazioni                  | La barra «Modifiche non ancora salvate» prende il posto dei segmenti nella stessa fascia (stessa altezza, niente salti) e sta nella colonna del modulo. Mai una barra fissa sul fondo: copre per forza ciò che scorre sotto. «Salva» è un `submit` legato al modulo (`form="…"`); sul telefono il tasto è «Salva», il nome accessibile resta «Salva parametri»                                                                                                                                                                                                                                                                                                                                                                                                  |
| Campi numerici          | impostazioni                  | Testo con `inputmode="numeric"`, solo cifre (anche incollate), tante cifre quante ne ha il massimo, unità dentro il campo («giorni», «min», «%»). L'errore dice l'intervallo e l'unità, compare quando si esce dal campo e sparisce appena il valore è giusto; un salvataggio con un errore non parte (`settings-limits.ts`)                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Menu delle azioni       | operatori                     | Le azioni su una persona stanno in un menu «⋯» (44 px sul telefono, 32 sopra), con «Disattiva» in fondo in `danger`; «Riattiva» resta un pulsante visibile. Quattro pulsanti per riga non stanno in 720 px                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Dato nascosto           | rapporto del pilota           | Sotto ogni «—» c'è il motivo a 13 px («Nascosto: un dato del periodo ha meno di 5 pratiche»). «Questa settimana» conta tutto, per uso interno; il rapporto è fatto per essere condiviso e nasconde i gruppi sotto 5                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Grafico giornaliero     | metriche                      | Disegnato alla larghezza che ha (mai un disegno ridotto: i testi restano da 13 px). Con pochi giorni di dati, o con più di metà dei giorni vuoti, barre affiancate (8 px, raggio 2) e la nota «Pochi giorni di dati»; altrimenti linee. Asse a passi interi (1, 2, 5, 10…), 16 px di margine a destra                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Testo minimo            | tutta la console              | Mai sotto i 13 px: metadati e note in `text-[0.8125rem]` `ink-3`, anche dentro le pillole                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Barra del fascicolo     | fascicolo (desktop)           | Fissa in alto, controlli da 32 px: «← Pratiche», «Prossima pratica», poi «Chiedi» (ghost, ⌘J), i passi secondari ghost, **una sola primaria** (il passo che la pratica aspetta) e «Altro». Tasti nei tooltip con `Kbd`. «Assegna a me» sta accanto all'assegnatario sotto il nome                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Barra in basso          | fascicolo (telefono)          | Sotto `lg`: in alto solo «← Pratiche» e «Prossima»; in basso, fissa con `shadow-dock` e safe area, la primaria a tutta larghezza (48 px) e «Altro» quadrato da 48 px, che contiene gli altri passi e «Chiedi al fascicolo». Il contenuto lascia lo spazio e `scroll-padding-bottom` tiene i campi fuori dalla barra. Niente pulsanti flottanti sopra il contenuto                                                                                                                                                                                                                                                                                                                                                                                               |
| Striscia del pilota     | fascicolo                     | La domanda alla cieca è una striscia alta 48 px (`stamp-wash/50`) con due pulsanti da 28 px; la scelta registra subito («Non ancora» chiede prima il motivo, sulla stessa striscia)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Tooltip                 | `Tooltip`                     | Fondo `contrast`, 12 px, tasti come keycap chiari; solo puntatore e focus da tastiera, mai sul tocco. Aggiunge al nome del controllo, non lo sostituisce                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Disattivato             | `Button`                      | Opacità 0,45, saturazione dimezzata, cursore `not-allowed`, nessun hover né pressione: un tasto spento non deve sembrare chiaro o premuto                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Primaria nel tema scuro | `Button`, `console-theme.css` | Riempimento `#3b5bdb` con testo bianco (5,9:1), hover `#4c6ef5`: lo `stamp` chiaro del tema scuro resta per link e testo. Una sola primaria piena per schermata, ed è della pagina                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Empty state             | `EmptyState`                  | Il blocco tiene la cornice (bordo 1 px `line`, raggio 10) e dice una frase: icona grigia su un disco `sunk`, titolo a 16 px, testo `ink-3`, un’azione. Niente piastrelle con ombra, niente illustrazioni                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Barra laterale (2)      | `ConsoleShell`                | Tre gruppi: lavoro, «Amministrazione» (solo admin, con etichetta), «Aiuto» in fondo sopra l'operatore; «Cerca» è disegnato come un campo                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Tabella della coda      | coda                          | Direttamente sul foglio, senza scheda e senza fascia: intestazioni a 13 px peso 500 `ink-3` su un filetto, righe divise da filetti `line`; la tabella sborda di 12 px a sinistra e a destra perché il riempimento dell’hover non tocchi il testo, che resta sul bordo del titolo. Lo scheletro ha le stesse colonne e la stessa altezza di riga                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Selezione               | `QueueAssign`                 | Barra fluttuante centrata sulla colonna del contenuto (`shadow-float`, anello `line`), non una fascia a tutta larghezza                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Tasto                   | `Kbd`                         | Un tasto visto dall'alto: 20 px, fondo `surface`, bordo inferiore `line-strong`; dentro un pulsante il tasto è `aria-hidden` (lo dice `aria-keyshortcuts`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Palette ⌘K              | `CommandPalette`              | Righe di 40 px su una riga sola (nome, poi dettagli in `ink-3`, stato come pillola in fondo); evidenziata su `sunk` con l’icona `ink`, senza movimento; piè con ↑ ↓ ↵. È un pannello che galleggia: bordo 1 px e `shadow-float`, raggio 16. All’apertura, in quest’ordine: «Da revisionare» (le prime 5 della coda, dalla copia già in memoria: nessuna richiesta per aprire), «Aperte di recente», «Azioni», le pagine; scrivendo, le pratiche per nome o codice e «Filtra la coda» se la parola è il nome di una pratica («isee»). Non è un dialogo modale per Radix (niente `aria-hidden` su tutta la pagina né blocco dello scroll, che ricalcolavano stile e layout di tutta la console a ogni ⌘K): ha il suo velo, `aria-modal` e Tab che resta nel campo |
| Visore                  | `DocumentViewer`              | Un secondo foglio posato sul primo: staccato 8 px da alto, basso e destra come il foglio della console, bordo 1 px, nessuna ombra (il velo separa già). Il titolo è la voce a cui il file è abbinato (in grassetto), la persona in pillola, il nome del file in `ink-3`; se il controllo automatico pensa a un altro tipo, il pannello lo dice in cima («Sembra: … (45%)» con l’icona `warn`). Da `xl` tre colonne: elenco dei file con il punto di stato (14 rem, senza numeri d’ordine: la posizione la dice «1 / 3» in alto; il file aperto ha la pillola grigia della navigazione), anteprima su `sunk` come un foglio sul tavolo, decisione e controllo automatico (20 rem)                                                                                |
| Evidenza                | «Da guardare», copilota       | Ogni punto che viene da un file ha «Documento», che lo apre nel visore; se la frase nomina già la voce, la fonte è una freccia → in fondo alla frase, legata all'ultima parola (mai sola a inizio riga), non una riga «Vai alla voce»                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Niente doppioni         | copilota, «Da guardare»       | I documenti mancanti stanno solo in «Da guardare»: il copilota dà la sintesi, le incongruenze e il passo suggerito. Il nome della persona non si ripete dopo una voce che lo contiene già (`withMember`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Avvisi ripetuti         | voce della checklist          | Al massimo due avvisi per voce, poi «e altri N avvisi»: con molti file uguali la voce resta leggibile. Il colore sta nell'icona da 14 px (`warn` o `danger`), il testo è `ink-2` a 14 px su due righe al massimo, poi «Mostra tutto»                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Dialoghi                | `Dialog` nella console        | Titolo a 20 px e padding di 20 px sotto `:root.console`; anello `line` di 1 px che nel tema scuro disegna il bordo. Un dialogo da leggere (le scorciatoie) mette il focus sul foglio, non sulla X (`focusContent`). Velo `scrim` al 60% (cioè al 24%) per palette, visore e dialoghi; pieno (`destructive`) solo per le conferme che cancellano o chiudono. Alla chiusura il focus torna a chi ha aperto (`useReturnFocus` in `components/ui/return-focus.ts`: Radix lo rimanda al suo `Trigger`, e i nostri dialoghi si aprono da uno stato); `returnFocusTo` serve solo se quel controllo non c’è più                                                                                                                                                         |
| Dati del cittadino      | ovunque                       | Nomi e nomi di file con `dir="auto"`: un nome arabo tiene la sua direzione anche in una riga italiana                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Anteprima che carica    | visore                        | Una pagina in proporzione 3:4 (`surface`, bordo 1 px `line`) con uno spinner da 20 px e «Carico l’anteprima…» a 13 px `ink-3`; dopo 8 s «Non si carica? Scarica il file». La decisione accanto funziona già                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| «Segna come pronta»     | fascicolo                     | Il tasto non promette ciò che il server rifiuta: se una voce obbligatoria non è verificata o segnata come non necessaria (la regola di `PATCH /cases/:id`), apre «Non si può ancora segnare come pronta» con ciò che manca e i due passi utili («Controlla i documenti», «Chiedi integrazione»); niente «Segna comunque». Un 409 di regola mostra il messaggio del server, uno di versione «La pratica è cambiata nel frattempo»                                                                                                                                                                                                                                                                                                                                |

#### Strati della console

Un numero per ruolo, mai valori liberi (`console-shell.tsx`):

| `z` | Cosa                                                                                                               |
| --- | ------------------------------------------------------------------------------------------------------------------ |
| 20  | Barre della pagina: barra del fascicolo, avviso d’errore fisso, barra in basso del telefono, barra della selezione |
| 30  | Barre della shell: testata del telefono, barra «La sessione è scaduta»                                             |
| 40  | Menu della console sul telefono; mentre è aperto il `main` è `inert`                                               |
| 50  | Ciò che galleggia: dialoghi, menu, tooltip, palette, visore (lo schermo intero del QR è a 60)                      |

Una barra della pagina non supera mai la shell: prima il menu del telefono si apriva sotto la
barra delle azioni del fascicolo (20 contro 30).

#### «Avanti!», il prossimo numero

Sopra le schede della coda, un biglietto alto 64 px (`components/console/next-up.tsx`): la forma
del marchio, tacche da 12 px a maschera, bordo 1 px `line` disegnato da un secondo livello
(la maschera taglierebbe un bordo), `surface`, nessuna ombra (`ticket-edge`, con il tasto
`ticket-cut`, in `components/brand/ticket.css`: lo stesso file del sito e del cittadino). A sinistra la matrice: «Prossimo»
e il numero come lo chiama lo sportello, l’iniziale dello sportello (la prima parola che
distingue) e le ultime tre cifre del codice, in mono 24 px, poi la perforazione tratteggiata. Nel
corpo il nome (15/600) e, a 13 px, **il perché è la prossima**, poi pratica, documenti e attesa.
A destra «Avanti» con ⌘↵ (sul telefono un tasto da 48 px con la freccia).

- **Ordine e motivo** (`lib/console/next-up.ts`): solo pratiche inviate e di nessuno, dalla più
  vecchia (`sort=waiting`); prima chi aspetta oltre i 2 giorni lavorativi, poi «quasi pronta», poi
  «revisione rapida» (suggerimenti dell’AI), poi la più vecchia. La frase sul biglietto è il
  gradino che l’ha scelta: niente motivi inventati.
- **Cosa fa**: come «Assegna a me» del fascicolo, assegna a chi preme e avvia la revisione
  (`PATCH` con la versione letta), poi apre il fascicolo. Se un collega l’ha presa prima, il server
  risponde 409: nessun errore, il biglietto passa al numero dopo e lo dice («… non è più in
  coda»); non apre mai una pratica che l’operatore non ha visto. Con un 403 il tasto diventa «Apri».
- **Vuoto**: biglietto tratteggiato, «Nessuno in coda. Il prossimo numero arriva qui.», oppure «Le
  pratiche da revisionare sono già tutte in carico.» se ce ne sono ma tutte assegnate.
- **Movimento**: il numero nuovo entra con `console-arrive` una volta; nessuna uscita (si cambia
  pagina) e nessuna animazione sui refresh. Mentre carica, uno scheletro della stessa altezza.

#### L’evidenziatore nel fascicolo

Ciò che Avanti ha letto e nessuno ha ancora confermato porta il tratto giallo (`.console-reading`:
un livello dietro il testo, così sparisce con una dissolvenza di 200 ms quando l’operatore
verifica, e compare la spunta `stamp` da 14 px). Il testo resta `ink`: 14,9:1 sul giallo chiaro,
10,0:1 sull’oliva scuro del tema scuro (un giallo acceso sotto testo chiaro non passerebbe AA).
Non solo colore: il nome accessibile dice «letto da Avanti, da confermare» o «confermato».

- **Dove**: il tipo di documento riconosciuto sulle pillole dei file in «Documenti»; intestatario,
  anno e scadenza letti dal controllo automatico nel visore; gli importi che l’AI propone nel
  prospetto DSU (finché non sono confermati).
- **Il conto**, sotto il nome: «Letti da Avanti 5 documenti · confermati 2» e una barra da 2 px
  (giallo i letti, `ink` i confermati). Conta solo i documenti di cui Avanti ha riconosciuto il
  tipo (`lib/console/readings.ts`), l’unica lettura che ogni fascicolo porta, con l’AI o senza;
  confermato = voce verificata, un file rifiutato o una voce «non necessaria» non contano. Non
  conta, di proposito: `facts[].source` (oggi sempre «citizen»), le righe del prospetto lette da
  un documento (senza valore finché non confermate) e le proposte dell’AI sul prospetto, che
  arrivano con una richiesta a parte solo a prospetto aperto: un conto che le includesse
  cambierebbe aprendo una sezione.

#### Pagine di gestione

Metriche, Stato, Rapporto, Impostazioni, Rinnovi, Registro, Sportelli, Account, Aiuto e accesso.
Ogni schermata risponde prima alla sua domanda, con il blocco più grande; queste regole valgono
sopra la tabella qui sopra dove la contraddicono (grafico giornaliero, indice delle sezioni).

| Pattern                     | Dove                         | Regola                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------------- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Domanda della pagina        | Andamento, Stato             | «Andamento» è una voce sola con tre viste a schede-link (`PerformanceTabs`), una domanda ciascuna. Questa settimana: «cosa devo fare?», la risposta in una frase, quattro numeri con la fonte («Misurato», «Controllo automatico») e l'elenco delle azioni. Rapporto: «sta funzionando?», il verdetto in una frase, le tre soglie con i due percorsi a confronto e che cosa manca per decidere; il resto è chiuso. Registro: quanti casi mancano. Stato: «funziona tutto?» |
| Tempo e domanda di chiusura | fascicolo                    | Un solo elemento (`WorkTimer`) sotto le letture: testo da 13 px, mai colorato mentre conta. Alla chiusura diventa un foglietto in basso che non ruba il fuoco e si chiude senza rispondere. Nessuna cifra per operatore, da nessuna parte                                                                                                                                                                                                                                  |
| Pannello                    | tutte                        | `rounded-md border border-line bg-surface` (costante `PANEL` in `components/console/admin/panel.tsx`, uguale a `Panel`), titolo 16/600 nella faccia di testo. Mai `ring-1`: è un'ombra e l'ispettore la conta come tale                                                                                                                                                                                                                                                    |
| Numeri                      | tutte                        | Faccia di testo, `tabular`: la risposta della pagina 30 px, i fratelli 24, nelle righe 16. Un valore mancante è un «—» piccolo e grigio, mai alto come una cifra; uno zero è «0»                                                                                                                                                                                                                                                                                           |
| Grafico giornaliero         | Metriche                     | Una tinta: «Inviate» in `stamp`, «Avviate» in grigio (`ink-3` al 45%). Con pochi dati barre: affiancate da 9 px per giorno in su, sotto si sovrappongono (la grigia dietro, la blu più stretta davanti). Alto quanto il pannello accanto; il periodo vuoto si disegna con la sua frase                                                                                                                                                                                     |
| Elenchi con una cifra       | Questa settimana             | Cinque righe e «Altre N: …» con la somma; sotto ogni etichetta una barra da 2 px senza traccia, grigia, la prima in `ink`                                                                                                                                                                                                                                                                                                                                                  |
| Contatori                   | Stato                        | Righe etichetta/cifra in un pannello, colore e icona solo su ciò che non va; «non misurato» al posto della cifra quando manca; righe da 44 px; tutti a zero: «Niente da segnalare» e l'elenco chiuso sotto                                                                                                                                                                                                                                                                 |
| Campione                    | Rapporto                     | Sotto ogni percorso «n di 50» e la barra al rapporto vero; se il campione è «<5» o nascosto lo dice in parole e la barra è vuota                                                                                                                                                                                                                                                                                                                                           |
| Due colonne                 | Impostazioni, Account, Aiuto | Ogni area: a sinistra (15 rem, ferma mentre si scorre) titolo 18/600, a cosa serve e la sua azione; a destra i pannelli. Sul telefono si impilano. Il modulo dei parametri abbraccia le due colonne, così la barra delle modifiche resta nella sua colonna                                                                                                                                                                                                                 |
| Indice delle sezioni        | Impostazioni                 | La fascia è `bg-surface` e scorre di lato sul telefono senza sfumatura: il segmento tagliato al bordo dice già che continua                                                                                                                                                                                                                                                                                                                                                |
| Una pillola per riga        | Operatori, Rinnovi           | Operatori: solo «Disattivato»; ruolo e verifica in due passaggi sono parole nella seconda riga. Rinnovi: documenti come conteggi in parole, `warn` solo su «da aggiornare»                                                                                                                                                                                                                                                                                                 |
| Tabelle                     | Rapporto, Rinnovi, Registro  | Nessuna fascia d'intestazione: 13 px `ink-3` peso 500, alta 36 px, un filetto sotto. Sul telefono il «Per sportello» del Rapporto diventa righe a due livelli, mai una tabella che scorre                                                                                                                                                                                                                                                                                  |
| Accesso                     | `/console/accedi`            | La scheda del fascicolo è disegnata come la console (icona colorata da 16 px, niente dischi, ombra o maiuscoletto); il tratto dell'evidenziatore è il solo gradiente, perché è il segno della marca                                                                                                                                                                                                                                                                        |
| Stesso nome, stessa misura  | Andamento, Stato             | Due cifre con lo stesso nome misurano la stessa cosa. «Arrivate» (Questa settimana) e «Fascicoli inviati allo sportello» (Stato) sono il primo invio; il Rapporto conta la coorte («Inviate, fra le avviate»). Dove una differenza resta (fascicoli cancellati, gruppi sotto 5) la nota accanto alla cifra la dice. Un'organizzazione non contata nel piano (demo, prova) non vede «Uso del piano»: niente zeri finti                                                      |
| Motivo del «—»              | Rapporto                     | Sotto la cifra nascosta il gruppo piccolo per nome («Nascosto perché Milano Loreto ha meno di 5 pratiche»), sotto le cifre l'elenco completo; «Mostra solo …» solo per uno sportello che da solo è pubblicabile                                                                                                                                                                                                                                                            |
| Salvataggio a campi         | Impostazioni                 | Il modulo invia solo i campi cambiati, con il valore letto (`expected`). Se un altro li ha cambiati nel frattempo non si salva nulla: avviso `warn` in cima al modulo, a fuoco, con il valore attuale di ogni campo; le modifiche restano a schermo e un secondo «Salva» è una scelta                                                                                                                                                                                      |
| Solo le eccezioni           | Rinnovi, Registro            | Una colonna non ripete lo stesso valore su ogni riga: il caso normale sta nell'intestazione («Rinnovo: da preparare»), sulla riga solo ciò che fa eccezione (avviso email come icona con tooltip). Nel Registro la notizia è l'azione (semibold), il nome è inchiostro regolare; stessa persona, stessa pratica, stesso minuto: una riga                                                                                                                                   |
| Oggetto vero                | Sportelli                    | Accanto al QR l'anteprima del cartello A4 a 120 px (lo stesso `PosterSheet` che si stampa), il link pubblico come link a 13 px                                                                                                                                                                                                                                                                                                                                             |
| Una primaria                | Account                      | «Aggiorna password» resta con il bordo finché i tre campi non sono pieni: la primaria piena della pagina è «Attiva» della verifica in due passaggi                                                                                                                                                                                                                                                                                                                         |
| Focus dopo un'azione        | tutte                        | Chiuso un dialogo (conferma, nuova password, revoca), il focus torna al controllo che l'ha aperto (`useReturnFocus`), o al più vicino se quello non c'è più. Dopo «Salvati» o «Annulla» il focus va al modulo                                                                                                                                                                                                                                                              |
| Contrasto elevato           | Impostazioni, Stato          | In `forced-colors` interruttori, barre e focus si disegnano in colori di sistema (`ButtonText`, `Highlight`): acceso e spento si leggono anche senza i nostri colori                                                                                                                                                                                                                                                                                                       |

## Landing

Pubblico e tono in [gtm/pubblico.md](gtm/pubblico.md). Direzione del 23 novembre 2026, data con
Taste Skill 2.1.5 (`draw.mjs`, seme 757250961, «One motif», palette e caratteri della marca
tenuti): **una sola forma presa dal soggetto governa tutto il sito.** «Avanti!» è la chiamata
dello sportello al numero successivo; il biglietto della coda (il marchio) diventa:

- il palco blu dell'hero, con la tacca ritagliata nel bordo sinistro, che sborda a destra;
- il pulsante principale (`ticket-btn`, tacche di 6 px) e i punti degli elenchi (`ticket-dot`);
- il biglietto su cui si posa la console in «Cosa vede l'operatore»;
- il campo blu del picco e la fascia di chiusura, con le tacche ai lati;
- il tagliando del pilota (matrice `stamp`, corpo `folder`, perforazione di punti carta);
- il marchio costruito in grande nel footer.

Le tacche sono sempre ritagliate con una maschera (il fondo si vede attraverso), mai dipinte.

Sequenza: hero (titolo sulla carta, demo dal vivo sul palco; da 900 px titolo nelle colonne 1–5 e
palco nelle 6–12, con il bordo all'altezza delle maiuscole del titolo, così il prodotto è sopra la
piega a 1440×900 e a 390×844, dove i tre fatti scendono sotto il palco) → «Prima dello sportello»
(titolo sulla carta, poi quattro campi con la stessa pratica) → «Cosa vede l'operatore»
(contrast, titolo su una riga sua, poi nomi grandi e parti della console) → «L'AI propone. L'operatore decide.» (i due interruttori veri delle impostazioni, con
cosa resta da spenti) → «Quante DSU fate in un anno?» (campo `stamp`, cifra del visitatore) →
«I dati restano del CAF.» (tabella spinta a destra, il registro attività della console) → pilota (calendario in
scala, tagliando) → FAQ → chiusura «Avanti» → footer.

Regole della casa per il sito, controllate da `inspect.mjs` e `lint.mjs` di Taste Skill:

- titoli al massimo su due righe a ogni larghezza; una frase grande è un paragrafo (≤ 36 px su
  desktop, ≤ 24 px sul telefono, tre righe);
- niente etichette sopra i titoli, niente numerazione 01/02, niente monospazio fuori dai frammenti
  del prodotto, niente filetti, gradienti, ombre a riposo, vetro o schede con icona;
- margini uguali ai due lati, nessuna metà di sezione vuota, un titolo per ogni sezione;
- testo corrente in inchiostro pieno da 17 px in su; nulla sotto i 13 px fuori dai frammenti;
- ogni frammento del prodotto ha la radice `data-ui` e le regole della console al suo interno;
- niente fotografie di beni culturali o di luoghi reali senza una decisione esplicita: le immagini
  del sito sono frammenti del prodotto; una foto trovata mostrerebbe il mondo intorno al CAF, mai
  un cliente, una sede o una persona di Avanti, e andrebbe accreditata nel footer.

Eccezioni ammesse, con il motivo: l'evidenziatore della demo è un tratto `linear-gradient` a un
solo colore (segue le righe a capo); le maschere delle tacche usano `radial-gradient` come buchi;
nei quattro campi le icone sono dentro i frammenti della console, non in cima a schede.

Controlli prima di cambiarla: 320, 375, 768 e 1440 px senza scorrimento orizzontale, zoom al
200% (viewport di 720 px), axe senza violazioni gravi su tutte le pagine del sito, e
`inspect.mjs` senza FAIL a 1440, 768 e 390 (`--allow icon-cards,gradient`).

## Cosa non diciamo

Niente statistiche inventate, niente "primo", "zero errori" o percentuali di risparmio prima di
una misura documentata (vedi [ricerca](research/README.md)). I numeri compaiono solo nella
console, misurati sulle pratiche reali.
