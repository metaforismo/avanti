import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { CHEVRON_PATH } from "@/components/brand/mark";

/*
 * Root level: shared by every area, so neither a display face (lib/fonts.ts: Next would preload
 * it on every route) nor site.css is imported here. The ticket and the ticket button are cut
 * with the same masks as on the site, written inline.
 */
const notches = (radius: number) => {
  const mask = `radial-gradient(circle ${radius}px at 0 50%, #0000 ${radius - 0.5}px, #000 ${radius}px), radial-gradient(circle ${radius}px at 100% 50%, #0000 ${radius - 0.5}px, #000 ${radius}px)`;
  return {
    maskImage: mask,
    WebkitMaskImage: mask,
    maskComposite: "intersect",
    WebkitMaskComposite: "source-in",
  } as const;
};

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center px-5 py-16">
      <div className="grid max-w-md justify-items-center text-center">
        <Link href="/" className="inline-block rounded-sm" aria-label="Avanti, pagina iniziale">
          <Logo />
        </Link>
        {/* The number nobody will call: a flat ticket, its notches cut through to the page. */}
        <span
          aria-hidden
          style={notches(12)}
          className="mt-12 inline-flex animate-pop items-center gap-4 rounded-[12px] bg-stamp py-4 ps-6 pe-8 text-on-stamp"
        >
          <svg viewBox="11 9 9.5 14" className="h-8 w-5 shrink-0">
            <path
              d={CHEVRON_PATH}
              fill="none"
              stroke="var(--marker)"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span className="tabular text-5xl leading-none font-bold tracking-[0.02em]">404</span>
        </span>
        <h1 className="mt-10 animate-rise text-[2.5rem] leading-[1.1] font-[650] tracking-[-0.01em] text-balance">
          Questa pagina non esiste
        </h1>
        <p className="mt-4 animate-rise text-lg text-ink-2 [animation-delay:60ms]">
          Se stavi aprendo il link della tua pratica, controlla di averlo copiato per intero oppure
          chiedi allo sportello di inviarlo di nuovo.
        </p>
        <Link
          href="/"
          style={notches(6)}
          className="group mt-8 inline-flex min-h-13 items-center gap-2.5 rounded-md bg-stamp px-6 text-base font-semibold text-on-stamp transition-[background-color,transform] duration-150 ease-(--ease-out) hover:bg-stamp-hover focus-visible:shadow-[inset_0_0_0_3px_var(--marker)] focus-visible:outline-none active:scale-[0.98]"
        >
          Vai alla pagina iniziale
          <ArrowRight
            className="rtl-flip size-4.5 text-marker transition-transform duration-200 ease-(--ease-out) group-hover:translate-x-0.5"
            aria-hidden
          />
        </Link>
      </div>
    </main>
  );
}
