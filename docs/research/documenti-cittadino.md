# Documenti del cittadino: un foglio per conto, ISEE corrente, identità, università

Fonti ufficiali consultate il **21 dicembre 2026**. Questo file spiega le scelte del catalogo
`2027-preparation.2`; le regole ISEE restano in [isee-2027.md](isee-2027.md).

## Saldo e giacenza media: un solo foglio per rapporto (P12)

- Le istruzioni DSU chiedono, per **ogni rapporto** del quadro FC2, il saldo al 31 dicembre e la
  giacenza media dello stesso anno, insieme a tipo, identificativo e codice fiscale
  dell'operatore. Sono due campi dello stesso rapporto, non due documenti.
  [Istruzioni DSU 2026, parte 2, §4.1](https://www.lavoro.gov.it/sites/default/files/strumenti-e-servizi/ISEE-Istruzioni-2026.pdf).
- Poste Italiane rilascia **una certificazione unica per persona** con saldo e giacenza media di
  conti, libretti, carte con IBAN e altri prodotti, anche chiusi nell'anno.
  [Poste, Rilascio certificazione ai fini ISEE](https://www.poste.it/rilascio-certificazione-ai-fini-isee).
- Per le singole banche non è stata trovata una fonte ufficiale che descriva il foglio: la voce
  accetta perciò più file («se te li danno in due fogli, caricali tutti e due»).

Conseguenze nel prodotto:

- una voce `bank_certificate` per rapporto; nel prospetto DSU «Saldo al 31 dicembre» e «Giacenza
  media» puntano allo stesso documento;
- il foglio delle Poste può coprire più rapporti della stessa persona: lo stesso file si può
  mettere su più voci («Qui dentro ci sono più documenti»);
- le pratiche aperte con `2027-preparation.1` non hanno `catalog_version` nelle risposte e tengono
  `account_balance` e `account_average`: nessun documento perde il suo posto.

## Calo di reddito recente (P16)

L'ultima domanda dell'intervista ISEE chiede se qualcuno ha perso il lavoro o ha avuto un forte
calo di reddito. Il «sì» produce solo una nota per l'operatore, «valutare ISEE corrente»: nessun
documento in più e nessuna promessa al cittadino. Le condizioni e la fonte sono in
[isee-2027.md](isee-2027.md), sezione «ISEE corrente: quando segnalarlo». Soglie e durate **non**
sono scritte nel prodotto, perché le istruzioni annuali possono cambiarle.

## Documento d'identità di chi non è cittadino italiano (P20.2)

- La carta d'identità può essere sostituita da un documento di riconoscimento equipollente: il
  passaporto è nell'elenco, insieme ad altre tessere con fotografia e timbro rilasciate da
  un'amministrazione dello Stato.
  [DPR 445/2000, art. 35](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.del.presidente.della.repubblica:2000-12-28;445~art35).
- Una dichiarazione inviata si presenta con la copia di un documento di identità di chi firma.
  [DPR 445/2000, art. 38](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.del.presidente.della.repubblica:2000-12-28;445~art38).
- Il permesso di soggiorno **non è nominato** nell'art. 35 e le fonti non ufficiali non concordano.
  Il testo dice quindi che il passaporto del proprio Paese va bene e che, con il solo permesso,
  decide lo sportello.

## Domanda sull'università e età (P20.5)

Le istruzioni DSU legano il quadro C alla **prestazione richiesta** (diritto allo studio
universitario, un quadro per studente) e non indicano un'età massima.
[Istruzioni DSU 2026, parte 3](https://www.lavoro.gov.it/sites/default/files/strumenti-e-servizi/ISEE-Istruzioni-2026.pdf).
L'unica esclusione sicura sarebbe un nucleo di soli minori sotto l'età dell'università, ma il
richiedente è sempre un adulto e può essere iscritto: la domanda resterebbe quindi per tutti. Una
fascia d'età sarebbe una scelta di prodotto, non una regola, e farebbe perdere lo studente adulto:
la domanda non è stata cambiata.
