# Misurare i tempi di lavoro nel pilota: regole e scelte

Letture del 21 dicembre 2026. Non è un parere: i punti **DA DECIDERE** sono del fondatore, del CAF
e dei rispettivi consulenti (lavoro e privacy).

Il registro dei tempi misura quanti minuti chiede una pratica. Lo fanno persone che lavorano, quindi
prima della privacy del cittadino viene quella dell'operatore.

## Cosa dicono le fonti

**Statuto dei lavoratori, art. 4** ([Normattiva][art4], testo in vigore dall'8 ottobre 2016).

- Comma 1: gli strumenti dai quali deriva anche la possibilità di controllo a distanza
  dell'attività dei lavoratori si usano solo per esigenze organizzative e produttive, sicurezza del
  lavoro o tutela del patrimonio, e si installano previo accordo sindacale o, in mancanza,
  autorizzazione dell'Ispettorato del lavoro.
- Comma 2: il comma 1 non si applica agli strumenti usati per rendere la prestazione lavorativa.
- Comma 3: le informazioni raccolte sono utilizzabili ai fini del rapporto di lavoro solo se il
  lavoratore ha avuto adeguata informazione su strumenti e controlli, e nel rispetto del Codice
  privacy.

**Il confine fra strumento di lavoro e aggiunta.** La [nota del Ministero del Lavoro del 18 giugno
2015][ministero] esclude dall'accordo PC, tablet e telefoni usati per lavorare, ma non quando sono
modificati, per esempio con software di localizzazione o filtraggio, per controllare il lavoratore.
La circolare INL n. 2 del 7 novembre 2016, sul GPS, considera strumento di lavoro il mezzo
indispensabile alla prestazione; ciò che è aggiunto per altre esigenze ricade nel comma 1. Il testo
ufficiale in PDF non era leggibile: la circolare è stata letta da una [copia di uno studio
professionale][inl].

Conseguenza prudente: il fascicolo di Avanti serve a lavorare, il cronometro no. Il cronometro è
probabilmente un **elemento aggiunto**, quindi il comma 1 potrebbe applicarsi. Non è stata trovata
una fonte ufficiale che si pronunci sui cronometri o sulla misura dei tempi via software.

**Garante, provvedimento n. 338 del 6 giugno 2024** ([doc. web 10029500][garante338]). Un
concessionario usava un software in cui i dipendenti registravano interventi, tempi e pause.
Violazioni accertate: artt. 5, par. 1, lett. a), 6 e 13 GDPR, per mancanza di una base giuridica
individuata e informativa inadeguata; ordine di adeguamento e sanzione complessiva di 120.000 euro,
che comprende anche un trattamento biometrico e non è divisa fra i due. Il caso insegna due cose:
servono base giuridica e informativa anche se lo scopo è organizzativo, e pause e tempi per persona
sono dati personali.

**Valutazione d'impatto.** Il [provvedimento n. 467 dell'11 ottobre 2018][garante467] elenca i
trattamenti che la richiedono. L'allegato (doc. web 9058979 e collegati) è un PDF che non è stato
possibile leggere: **da verificare** se la misura dei tempi vi rientra.

**Sistemi automatizzati.** Il [d.lgs. 152/1997, art. 1-bis][art1bis] chiede informazioni aggiuntive
per sistemi decisionali o di monitoraggio integralmente automatizzati, e lascia ferma l'applicazione
dell'art. 4. Il registro non decide nulla e si avvia a mano: probabilmente non vi rientra, da
confermare.

## Cosa registra Avanti

| Scelta                                 | Perché                                                                                                                   |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Spento finché il CAF non lo accende    | Accordo, autorizzazione e informativa vengono prima del primo minuto                                                     |
| Lo avvia l'operatore                   | Nessuna misura parte da sola su un fascicolo appena aperto; può mettere in pausa, correggere o togliere il tempo         |
| Nessun operatore nella riga            | La tabella `pilot_timings` non ha un campo per la persona; non c'è una vista per operatore, neanche per l'amministratore |
| Solo la settimana                      | Né giorno né ora: non ricostruisce orari, pause o presenze                                                               |
| Dal browser esce solo un totale        | Secondi sommati; mai clic, tasti o pagine                                                                                |
| Nessuna voce nel registro attività     | Quel registro tiene nome e istante: una voce per ogni minuto salvato ricreerebbe la traccia che questa tabella evita     |
| Minuti non più leggibili alla chiusura | Dopo la chiusura escono solo gli aggregati mensili di uno sportello                                                      |
| Tetto a 52 settimane                   | Il pilota finisce a marzo; un anno per rileggerlo, poi le righe si cancellano. Valore neutro, **DA DECIDERE**            |

**Limiti dichiarati.**

- Finché la pratica esiste la riga le è collegata, e la cronologia della pratica dice chi ci ha
  lavorato. Il prodotto non mostra mai i due dati insieme, ma chi ha accesso alla base dati potrebbe
  unirli: la riga **non è anonima**. Il collegamento cade quando la pratica è cancellata.
- In uno sportello con un solo operatore, i numeri dello sportello sono i suoi. Da dire
  nell'informativa; se non va bene, leggere solo il totale del CAF.
- Il cronometro avviato tardi conta meno lavoro di quello fatto, a favore di Avanti. Il rapporto lo
  scrive nel metodo e dichiara quante pratiche non hanno tempo.

## Che cosa esce, e perché a mesi interi

Un numero aggregato non basta a proteggere una persona se chi legge può chiederne quanti ne vuole.
Due rapporti che differiscono di un giorno danno, per sottrazione, i casi di quel giorno; con i turni
in mano, quel giorno è una persona. Vale anche con mediane e gruppi minimi, e vale per una riga per
caso, anche senza giorno né sportello.

Perciò l'unità di ogni numero pubblicato è **un mese di uno sportello**, e un'unità è in tutti i
numeri o in nessuno:

- con almeno 5 casi conta per lo sportello e per il totale;
- con meno di 5 conta solo nel totale, insieme agli altri sportelli piccoli dello stesso mese, se
  arrivano a 5;
- altrimenti in nessun numero, e il rapporto dice che alcuni casi non compaiono.

Il rapporto accetta solo mesi interi. Un mese vi entra tutto insieme, due settimane dopo la sua ultima
settimana (quando non si può più registrare nulla), e da quel giorno è **chiuso**: minuti, risposte e
righe non si correggono, una pratica riaperta non lo modifica, la purge toglie mesi interi. Così
nemmeno chiedere lo stesso rapporto ogni giorno isola un caso. La differenza fra due rapporti
qualunque è fatta di unità intere, da 5 casi in su. I test provano la sottrazione su tutte le
finestre e tutti gli sportelli (`pilot-timing-stats.test.ts`, `pilot-timings.test.ts`).

La stessa regola ha tolto altre tre vie:

- il tempo medio di revisione dal rapporto e da `GET /metrics`, che accetta un giorno solo;
- i minuti dall'elenco dei casi senza Avanti e dall'export del CAF, che ora contiene gli stessi
  aggregati mensili;
- il totale di una pratica aperta, visibile solo a chi l'ha in carico.

Prezzo: il risultato di marzo arriva il **12 aprile 2027**; a fine marzo decidono gennaio e febbraio.

**Che cosa resta.** Un mese di uno sportello con un solo operatore è suo. Una pratica non assegnata
mostra il totale a chi la apre, e chi si assegna una pratica altrui lo vede (l'assegnazione resta nel
registro attività). La scheda della pratica mostra già da prima il tempo di calendario della
revisione, che comprende pause e non è tempo di lavoro: **DA DECIDERE** se tenerlo. Fuori dal registro,
due rapporti possono rivelare quante pratiche ha avuto un mese anche se sono meno di 5: numeri di
pratiche, mai tempi.

## Cosa conta come lavoro

Il cronometro somma gli intervalli fra due azioni (puntatore, tastiera, scorrimento) se durano al
massimo **5 minuti**, o **15 minuti** quando la scheda è nascosta, perché l'operatore può stare
copiando nel gestionale. Un silenzio più lungo non è contato: al ritorno viene proposto, e decide
l'operatore. Oltre due ore non è proposto. Il confine dei 5 e dei 15 minuti è una scelta di progetto,
non viene da una fonte: **DA DECIDERE** con la prima sede.

## DA DECIDERE

1. Se servono accordo sindacale o autorizzazione dell'Ispettorato (art. 4, comma 1) prima di
   accendere il registro, sede per sede.
2. Base giuridica, testo dell'informativa agli operatori e necessità di una valutazione d'impatto.
   Il titolare è il CAF.
3. Sportelli con un solo operatore: escluderli, o informarne la persona.
4. Se la domanda alla chiusura resta facoltativa. Oggi lo è; il rapporto dichiara quanti hanno
   risposto.
5. Chi cronometra il percorso abituale e come si assegnano le persone ai due percorsi.
6. Mediana o media per la soglia dei 5 minuti. Oggi decide la mediana; la media è pubblicata per la
   sola stima economica.
7. Conservazione delle righe (oggi 52 settimane, poi via il mese intero).
8. Se per l'analisi finale servono i singoli casi. Oggi non escono mai: il protocollo chiede numeri,
   mediana e quartili, che il rapporto dà. Se servissero, solo a pilota finito, per tutto il CAF e con
   i minuti arrotondati.
9. Se tenere il tempo di calendario della revisione nella scheda della pratica.

[art4]: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:legge:1970-05-20;300~art4
[ministero]: https://www.lavoro.gov.it/notizie/pagine/strumenti-di-controlli-a-distanza
[inl]: https://www.studiocerbone.com/?p=29143
[garante338]: https://www.garanteprivacy.it/home/docweb/-/docweb-display/docweb/10029500
[garante467]: https://www.garanteprivacy.it/home/docweb/-/docweb-display/docweb/9058979
[art1bis]: https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:1997-05-26;152~art1bis
