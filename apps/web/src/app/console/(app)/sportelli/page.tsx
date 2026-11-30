"use client";

import { Printer } from "lucide-react";
import Link from "next/link";
import { useSyncExternalStore, type CSSProperties } from "react";
import { Button } from "@/components/ui/button";
import { FullscreenQr } from "@/components/ui/fullscreen-qr";
import { CopyButton } from "@/components/ui/copy-button";
import { PageContainer, PageHeader } from "@/components/ui/page-header";
import { QrCode } from "@/components/ui/qr-code";
import { Skeleton } from "@/components/ui/skeleton";
import { markFirstStep } from "@/lib/console/first-steps";
import { officePlace } from "@/lib/office-place";
import { useOperator } from "@/lib/console/operator-context";
import { PANEL } from "@/components/console/admin/panel";
import { PosterSheet } from "@/components/console/office-poster";
import { cn } from "@/lib/cn";

const subscribe = () => () => {};

// A printed poster is paper in any theme: the light palette's roles, for the thumbnail only.
const PAPER = {
  "--surface": "#ffffff",
  "--ink": "#141b2d",
  "--ink-2": "#485067",
  "--ink-3": "#5d6477",
  "--line": "#dde1e3",
  "--stamp": "#2440b3",
  "--marker": "#ffe45c",
} as CSSProperties;

export default function OfficesPage() {
  const operator = useOperator();
  const origin = useSyncExternalStore(
    subscribe,
    () => window.location.origin,
    () => "",
  );

  return (
    <PageContainer width="wide">
      <PageHeader
        className="items-start"
        title="Sportelli e QR"
        lead={
          <>
            Il cartello con il QR va in sala d&apos;attesa: chi aspetta inizia la pratica dal
            telefono.
          </>
        }
      />

      {/* One row per office: its QR at print size, then where it is, its link and what to do. */}
      <ul className={cn(PANEL, "mt-6 divide-y divide-line")}>
        {operator.offices.map((office) => {
          const link = origin ? `${origin}/s/${office.slug}` : "";
          return (
            <li
              key={office.id}
              className="grid gap-5 p-5 sm:grid-cols-[15.5rem_minmax(0,1fr)] sm:items-start lg:grid-cols-[15.5rem_minmax(0,1fr)_16rem]"
            >
              <div className="flex items-start gap-4">
                <div className="size-28 shrink-0 rounded-sm border border-line bg-white p-2">
                  {link ? (
                    <QrCode
                      value={link}
                      label={`QR dello sportello ${office.name}`}
                      className="[&_svg]:size-full"
                    />
                  ) : (
                    <Skeleton className="aspect-square rounded-xs" />
                  )}
                </div>
                {/* The A4 poster as it will hang: 210 mm drawn at 120 px (scale 120 / 793.7). */}
                <div
                  aria-hidden
                  inert
                  className="relative h-[170px] w-[120px] shrink-0 overflow-hidden rounded-xs border border-line bg-white"
                  style={PAPER}
                >
                  {link && (
                    <PosterSheet
                      officeName={office.name}
                      organizationName={operator.organization.name}
                      link={link}
                      className="absolute start-0 top-0 w-[210mm] origin-top-left scale-[0.1512] rtl:origin-top-right"
                    />
                  )}
                </div>
              </div>
              <div className="grid min-w-0 gap-3">
                <div className="min-w-0">
                  <h2 className="text-base leading-snug font-semibold [overflow-wrap:anywhere]">
                    {office.name}
                  </h2>
                  <p className="mt-0.5 text-[0.8125rem] text-ink-3">{officePlace(office)}</p>
                </div>
                {link ? (
                  <a
                    href={link}
                    target="_blank"
                    rel="noreferrer"
                    dir="ltr"
                    translate="no"
                    aria-label={`Link pubblico di ${office.name}: ${link}`}
                    className="w-fit max-w-full text-[0.8125rem] break-all text-stamp hover:underline"
                  >
                    {link}
                  </a>
                ) : (
                  <Skeleton className="h-5 w-72 max-w-full" />
                )}
                <div className="flex flex-wrap gap-2">
                  <Button asChild size="sm" variant="secondary">
                    <Link
                      href={`/stampa/${office.slug}`}
                      target="_blank"
                      onClick={() => markFirstStep(operator.id, "poster")}
                    >
                      <Printer className="size-4" aria-hidden />
                      Stampa il cartello
                    </Link>
                  </Button>
                  <CopyButton value={link} size="sm" />
                  {link && (
                    <FullscreenQr
                      value={link}
                      title="Prepara la tua pratica dal telefono"
                      caption={`${office.name}: inquadra il QR, scegli la lingua e inizia.`}
                    />
                  )}
                </div>
              </div>
              {/* What the citizen reads on the poster beside the QR, to check before printing. */}
              <div className="grid content-start gap-3 text-sm sm:col-start-2 lg:col-start-3">
                <dl className="grid gap-3">
                  <div>
                    <dt className="text-[0.8125rem] text-ink-3">Orari</dt>
                    <dd className={office.openingHours ? "text-ink" : "text-ink-3"}>
                      {office.openingHours || "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[0.8125rem] text-ink-3">Telefono</dt>
                    <dd className={cn("tabular", office.phone ? "text-ink" : "text-ink-3")}>
                      {office.phone || "—"}
                    </dd>
                  </div>
                </dl>
                {operator.role === "admin" && (
                  <Link
                    href="/console/impostazioni#sportelli"
                    className="w-fit text-[0.8125rem] font-semibold text-stamp hover:underline"
                  >
                    Modifica nelle impostazioni
                  </Link>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </PageContainer>
  );
}
