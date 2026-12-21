# Codice fiscale: regole e tabella dei codici catastali

**2 dicembre 2026.** Serve al prospetto DSU (P4 di
[`docs/product/opportunita-2026-12.md`](../product/opportunita-2026-12.md)): l'operatore digita il
codice fiscale di un componente e Avanti ne ricava data di nascita, sesso e comune o Stato estero
di nascita, con la fonte «ricavato dal codice fiscale». Il dato ricavato non è verificato: chi è
nato in un comune poi rinominato, o ha un codice attribuito con regole diverse, va controllato sul
documento.

## Regole di calcolo

Fonti: [DPR 605/1973](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.del.presidente.della.repubblica:1973-09-29;605)
(istituzione del codice fiscale); pagina dell'[Agenzia delle Entrate su codice fiscale e tessera
sanitaria](https://www.agenziaentrate.gov.it/portale/web/guest/codice-fiscale-e-tessera-sanitaria),
con «Normativa e prassi» e il «Servizio per verificare la correttezza formale del codice
fiscale». Le regole di composizione sono quelle del decreto del Ministero delle Finanze del
23 dicembre 1976 («Sistemi di codificazione dei soggetti da iscrivere all'anagrafe tributaria»):
**il testo non è stato recuperato dal sito della Gazzetta Ufficiale** (la pagina non si caricava il
2 dicembre 2026), quindi le regole sotto sono verificate solo sui casi di prova (il codice d'esempio
corrente `RSSMRA85T10A562S`, omocodia, 29 febbraio) e vanno confrontate con il decreto
prima del pilota. Fa fede, per ogni codice, il servizio di verifica dell'Agenzia.

- 16 caratteri: 3 lettere del cognome, 3 del nome, 2 cifre dell'anno, 1 lettera del mese
  (`A B C D E H L M P R S T`), 2 cifre del giorno (+40 per le donne), 4 caratteri del codice
  catastale del luogo di nascita (comune, oppure `Z` + 3 cifre per lo Stato estero), 1 carattere
  di controllo.
- Cognome: consonanti, poi vocali, poi `X` fino a 3. Nome: con 4 o più consonanti la 1ª, 3ª e 4ª;
  altrimenti come il cognome.
- Carattere di controllo: somma dei valori dei caratteri in posizione dispari (tabella di
  conversione del DM) e pari (`0–9` e `A–Z` da 0 a 25), resto della divisione per 26 come lettera.
- **Omocodia**: a due persone con lo stesso codice l'Agenzia sostituisce, partendo da destra, le
  cifre in posizione 7, 8, 10, 11, 13, 14, 15 con `L M N P Q R S T U V` (0–9) e ricalcola il
  carattere di controllo. Avanti accetta il codice così com'è e ricava i dati sulle cifre
  originali; la lettera del luogo (posizione 12) non è mai sostituita.
- **Secolo**: il codice ha solo due cifre dell'anno. Avanti sceglie l'anno più recente non futuro
  con quelle cifre; se il cittadino ha dichiarato un anno di nascita che termina con le stesse
  cifre, usa quello (persone con più di 100 anni). Con un anno dichiarato diverso il prospetto
  mostra l'avviso di discordanza.

Implementazione: `packages/core/src/codice-fiscale.ts` (pura, senza tabella: la usa anche la
console per controllare l'ultima lettera mentre l'operatore digita).

## Tabella dei codici catastali

| Dato              | Fonte ufficiale                                                                                                                 | Aggiornamento dichiarato dalla fonte              | Scaricato il    |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | --------------- |
| Comuni (storico)  | [ANPR, Archivio storico dei comuni (CSV)](https://www.anagrafenazionale.interno.it/wp-content/uploads/ANPR_archivio_comuni.csv) | 4 giugno 2026 (Vallecrosia → Vallecrosia al Mare) | 2 dicembre 2026 |
| Stati esteri      | [ANPR, Tabella 2 – Stati esteri (XLSX)](https://www.anagrafenazionale.interno.it/wp-content/uploads/tabella_2_statiesteri.xlsx) | 12 gennaio 2024                                   | 2 dicembre 2026 |
| Legenda dei campi | [Legenda archivio comuni](https://www.anagrafenazionale.interno.it/wp-content/uploads/2022/10/Legenda-ANPR-archivio-comuni.txt) | —                                                 | 2 dicembre 2026 |

Pagina di provenienza: [ANPR, Tabelle di decodifica](https://www.anagrafenazionale.interno.it/area-tecnica/tabelle-di-decodifica/).
L'archivio dei comuni dichiara come fonti Istat, Agenzia delle Entrate e Ministero dell'Interno;
il codice catastale (`CODCATASTALE`) è quello attribuito dall'Agenzia delle Entrate.

**Licenza.** [Note legali del sito ANPR](https://www.anagrafenazionale.interno.it/note-legali/):
dati e documenti pubblicati sono rilasciati con licenza
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.it), salvo dove diversamente
specificato. Attribuzione: «Contenuti rilasciati sotto licenza CC BY 4.0, attribuzione Ministero
dell'Interno», con l'indirizzo di provenienza sopra. La tabella in Avanti è un'opera derivata
(campi ridotti, periodi uguali accorpati).

Impronte SHA-256 dei file usati:

- `ANPR_archivio_comuni.csv`: `2a83f63414e43eae4ceba69b3c752d41fe8d091ff5a793fed3a5733041535530`
- `tabella_2_statiesteri.xlsx`: `9a1843f89ad6a0f6809bee93150c2c8f4a1d92130eddfdd03657b270614b4ed6`

### Cosa contiene il file generato

`packages/core/src/codici-catastali.data.ts` (circa 330 KB, 117 KB compressi), generato da
`packages/core/scripts/build-codici-catastali.mjs`:

- **9.864 codici di comuni**, attivi e cessati, con i nomi nel tempo: Biscari (RG) per chi è nato
  prima del 9 luglio 1938, Acate dopo. Per ogni codice: nome e sigla di provincia di ogni periodo
  (periodi consecutivi uguali accorpati) e data di cessazione se il comune non esiste più. Il
  codice `ND` (non disponibile) è escluso.
- **209 Stati e territori esteri** con codice `Z`: nome ANPR (`DENOMINAZIONE`). Le voci senza
  codice catastale (apolide, territori senza codice AT) sono escluse.

Il file è dati, non codice da leggere: si rigenera con

```sh
node packages/core/scripts/build-codici-catastali.mjs            # scarica da ANPR
node packages/core/scripts/build-codici-catastali.mjs comuni.csv stati.xlsx   # file locali
```

e va aggiornata questa pagina (date e impronte). Lo carica solo il server, alla prima richiesta
di un prospetto con codice fiscale (`import("@avanti/core/codici-catastali")`): non entra nei
bundle del browser.

## Limiti noti

- **Stati esteri cessati.** La tabella ANPR elenca gli Stati attuali: codici come `Z118`
  (Jugoslavia) o `Z135` (URSS), presenti su codici fiscali di persone nate prima dello
  scioglimento, non sono nella tabella. Il prospetto mostra allora «Stato estero, codice non in
  tabella: leggi il documento». Gli elenchi Istat dei Paesi esteri cessati
  ([pagina Istat](https://www.istat.it/en/classification/codes-of-foreign-territorial-units/))
  non erano scaricabili il 2 dicembre 2026 (risposta 404): da integrare quando lo sono.
- **Nome al momento della nascita.** Per i comuni rinominati il prospetto riporta il nome in uso
  alla data di nascita e, se diverso, quello attuale. Quale dei due vada nella DSU lo decide
  l'operatore sul documento d'identità.
- **Codici attribuiti dall'Agenzia con regole particolari** (errori di attribuzione mai corretti,
  codici provvisori numerici di 11 cifre): non sono codici di persona fisica regolari e Avanti li
  rifiuta o ne ricava dati da verificare. Fa fede la tessera sanitaria o il certificato
  dell'Agenzia.
