import type { Metadata, Route } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { PageHero } from "@/components/landing/page-hero";
import { isLeadField, LEAD_LABELS, LEAD_MESSAGES } from "@/lib/site/pilot-lead";

export const metadata: Metadata = {
  title: "Richiesta per il pilota",
  robots: { index: false },
};

/** Where the pilot form lands when it was sent without JavaScript (pilota/invia/route.ts). */
export default async function PilotOutcomePage({ searchParams }: PageProps<"/pilota">) {
  const { esito, campo } = await searchParams;
  const field = isLeadField(campo) ? campo : null;

  const content: { title: string; lead: string; back: { href: Route; label: string } } =
    esito === "ricevuta"
      ? {
          title: "Richiesta ricevuta, grazie",
          lead: "Vi scriviamo all’indirizzo che avete indicato per fissare una chiamata di mezz’ora, con voi e se possibile con un operatore.",
          back: { href: "/sicurezza", label: "Intanto: come trattiamo i dati" },
        }
      : esito === "controlla" && field
        ? {
            title: "Manca poco",
            lead: `${LEAD_LABELS[field]}: ${LEAD_MESSAGES[field]} Tornate al modulo: il browser di solito conserva quello che avete scritto.`,
            back: { href: "/#pilota", label: "Torna al modulo" },
          }
        : esito === "attendi"
          ? {
              title: "Troppe richieste ravvicinate",
              lead: "Per proteggere il modulo accettiamo poche richieste al minuto dalla stessa rete. Riprovate tra qualche minuto.",
              back: { href: "/#pilota", label: "Torna al modulo" },
            }
          : {
              title: "Invio non riuscito",
              lead: "La richiesta non è arrivata. Riprovate tra poco.",
              back: { href: "/#pilota", label: "Torna al modulo" },
            };

  return (
    <article className="pb-28 lg:pb-40">
      <PageHero title={content.title} lead={content.lead}>
        <Link
          href={content.back.href}
          className="group t-body inline-flex min-h-11 items-center gap-2 rounded-sm font-semibold text-stamp"
        >
          {content.back.label}
          <ArrowRight
            className="rtl-flip size-4 transition-transform duration-200 ease-(--ease-out) group-hover:translate-x-0.5"
            aria-hidden
          />
        </Link>
      </PageHero>
    </article>
  );
}
