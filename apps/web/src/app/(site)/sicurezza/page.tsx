import Link from "next/link";
import { Stamp } from "@/components/brand/desk-objects";
import { PageCta, PageHero } from "@/components/landing/page-hero";
import { RuleList } from "@/components/landing/rule-list";
import { sitePage } from "@/lib/site/metadata";

export const metadata = sitePage({
  title: "Sicurezza e dati",
  description:
    "Come Avanti protegge i documenti dei cittadini: ruoli GDPR, link personali, isolamento tra CAF, controllo dei file, audit e uso dell’AI.",
  path: "/sicurezza",
});

// Every statement here must match what the code does (see docs/SECURITY.md). No certifications
// or guarantees that are not in place.
const CONTROLS = [
  {
    title: "Il CAF resta titolare dei dati",
    summary: "Avanti tratta i fascicoli per conto del CAF, con un accordo scritto.",
    body: "Avanti tratta i fascicoli per conto del CAF o del patronato, come responsabile ai sensi dell’art. 28 GDPR, con un accordo scritto. I fascicoli non vengono usati per marketing né per addestrare modelli.",
  },
  {
    title: "Link personali, non password",
    summary: "Link casuali che scadono; nel database solo la loro impronta.",
    body: "Il cittadino accede con un link casuale a 256 bit. Nel fascicolo ne conserviamo solo l’impronta (hash): chi legge il database non può ricostruire i link. L’unica eccezione è l’invito al rinnovo, per cui il link resta cifrato nella coda delle email finché non parte. Ogni link scade; la durata la decide il CAF.",
  },
  {
    title: "Ogni CAF vede solo le sue pratiche",
    summary: "L’organizzazione viene dalla sessione, mai dal browser.",
    body: "L’organizzazione si ricava dalla sessione dell’operatore, mai da quello che arriva dal browser. Pratiche, documenti, export e metriche di un altro CAF risultano inesistenti.",
  },
  {
    title: "Accessi degli operatori",
    summary: "Verifica in due passaggi, sessioni protette, tentativi limitati.",
    body: "Password conservate con scrypt e sale casuale. Verifica in due passaggi con app di autenticazione e codici di recupero, che il CAF può rendere obbligatoria. Sessioni in cookie protetti, con scadenza massima, e controllo dell’origine su ogni modifica per bloccare richieste da altri siti. Tentativi di accesso limitati. Un account disattivato o una sessione chiusa non possono più modificare nulla, nemmeno con una richiesta già partita.",
  },
  {
    title: "Documenti controllati prima di essere accettati",
    summary: "Tipo riconosciuto dal contenuto, permessi prima di ogni download.",
    body: "Massimo 4 MB per file. Il tipo si riconosce dal contenuto, non dall’estensione dichiarata. I nomi dei file vengono ripuliti e i file si scaricano solo dopo il controllo dei permessi.",
  },
  {
    title: "Registro degli accessi, log senza dati personali",
    summary: "Chi ha fatto cosa resta registrato; i log non contengono dati personali.",
    body: "Chi ha fatto cosa e quando resta registrato: il responsabile del CAF consulta il registro attività (accessi anche falliti, fascicoli aperti, esportazioni, cancellazioni) e lo esporta. I log tecnici contengono categorie, tempi e conteggi: mai nomi, codici fiscali, contatti o contenuto dei documenti.",
  },
  {
    title: "Conservazione decisa dal CAF",
    summary: "Durata dei link e dei documenti, per ogni CAF.",
    body: "Durata dei link e conservazione dei documenti sono configurabili per ogni CAF. Su richiesta del CAF cancelliamo dati e file di un fascicolo da Avanti, senza toccare l’archivio ufficiale del gestionale.",
  },
  {
    title: "Email senza link, salvo l’invito al rinnovo",
    summary: "Gli avvisi non contengono link né dati della pratica.",
    body: "Gli avvisi al cittadino non contengono link né dati della pratica, per non insegnare a cliccare su email che potrebbero essere imitazioni. L’unica email con il link personale è l’invito al rinnovo dell’ISEE: parte solo se il cittadino l’ha chiesto e il CAF ha attivato gli inviti. Le email restano cifrate finché non partono; quelli che il cittadino può far partire da solo, come la ricevuta, sono limitati per destinatario.",
  },
  {
    title: "AI con il minimo indispensabile",
    summary: "A ogni compito arriva solo ciò che serve, e decide una persona.",
    body: "A ogni compito arriva solo ciò che serve: il messaggio del cittadino con le domande aperte, il singolo documento da leggere, il fascicolo senza contatti, note interne né nomi dei file per il riepilogo dell’operatore. Fornitori, regioni, conservazione dei dati e uso per l’addestramento sono scritti nell’elenco allegato all’accordo e li approva il CAF prima del primo cittadino; senza garanzie adeguate Avanti lavora con le sole regole. Avanti non salva le registrazioni vocali. Il testo dei cittadini è trattato come dato, mai come istruzione. Dalle impostazioni il CAF può spegnere l’assistente dei cittadini e il copilota degli operatori: senza, intervista e controlli funzionano con le regole. Nulla di ciò che propone l’AI diventa una risposta o un valore senza la conferma di una persona.",
  },
] as const;

const BEFORE_REAL_DATA = [
  "Accordo di nomina a responsabile del trattamento (art. 28 GDPR)",
  "Valutazione d’impatto (DPIA) per dati economici, minori e salute",
  "Elenco dei fornitori di AI e di hosting che usiamo (subresponsabili): regione e conservazione",
  "Durate di conservazione e procedura per le richieste degli interessati",
  "Informativa per i cittadini nelle lingue usate allo sportello",
] as const;

export default function SecurityPage() {
  return (
    <article>
      <PageHero
        title="Come trattiamo i documenti dei cittadini."
        lead="In concreto, senza «certificato» o «garantito» dove non c’è una certificazione."
      />

      <RuleList items={CONTROLS} label="Controlli di sicurezza" />

      <section aria-labelledby="before" className="bg-folder py-24 lg:py-32">
        <div className="frame grid gap-x-6 gap-y-10 lg:grid-cols-12">
          <div data-reveal="stagger" className="lg:col-span-5">
            <h2 id="before" className="t-head max-w-[16ch]">
              Prima di trattare dati reali
            </h2>
            <p className="t-body mt-5 max-w-[34ch] text-ink">
              Da firmare con ogni CAF pilota, insieme, prima del primo cittadino.
            </p>
          </div>
          <div className="relative lg:col-span-6 lg:col-start-7 lg:self-end">
            <Stamp className="absolute end-0 -top-14 hidden text-[0.8125rem] sm:inline-flex">
              <span>Prima del</span>
              <span className="mt-0.5">primo cittadino</span>
            </Stamp>
            <ul data-reveal="stagger" className="grid gap-5">
              {BEFORE_REAL_DATA.map((item) => (
                <li key={item} className="t-body flex gap-4 text-ink">
                  {/* An empty box: to be ticked with the CAF, not already done. */}
                  <span
                    aria-hidden
                    className="mt-0.5 size-6 shrink-0 rounded-[5px] bg-surface ring-2 ring-line-field ring-inset"
                  />
                  {item}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <PageCta title="Documentazione per il vostro DPO">
        <p>
          Avete domande tecniche o volete la documentazione completa?{" "}
          <Link href="/#pilota">Scriveteci dal modulo del pilota</Link>. Per i cittadini c’è l’
          <Link href="/privacy">informativa privacy</Link>.
        </p>
      </PageCta>
    </article>
  );
}
