import { app } from "@avanti/api";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { PlainType } from "@/components/brand/plain-type";
import { OfficeStart, type OfficeInfo } from "@/components/citizen/office-start";
import { acceptedLanguage } from "@/lib/citizen/accept-language";
import { MESSAGES } from "@/lib/citizen/messages";

const PRIVATE = { robots: { index: false }, referrer: "no-referrer" } satisfies Metadata;

/** The phone's language, as its browser announces it: the page arrives already in it. */
async function phoneLanguage() {
  return acceptedLanguage((await headers()).get("accept-language"));
}

export async function generateMetadata(): Promise<Metadata> {
  return { ...PRIVATE, title: MESSAGES[await phoneLanguage()].start.pageTitle };
}

/**
 * The office is read with the page so its name is in the first paint: people arrive from the
 * waiting-room QR, often on a slow connection. Any failure falls back to the client fetch.
 */
async function loadOffice(slug: string): Promise<OfficeInfo | "missing" | null> {
  try {
    const response = await app.request(`/api/offices/${encodeURIComponent(slug)}`);
    if (response.status === 404) return "missing";
    return response.ok ? ((await response.json()) as OfficeInfo) : null;
  } catch {
    return null;
  }
}

export default async function OfficePage({ params }: PageProps<"/s/[office]">) {
  const { office } = await params;
  const language = await phoneLanguage();
  return (
    <PlainType>
      <OfficeStart
        officeSlug={office}
        initial={await loadOffice(office)}
        initialLanguage={language}
        catalog={language === "it" ? undefined : MESSAGES[language]}
      />
    </PlainType>
  );
}
