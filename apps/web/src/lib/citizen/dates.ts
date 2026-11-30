import type { Language } from "@avanti/contracts";

/** A day as the citizen reads it, in their language and on the office's clock. */
export function citizenDate(language: Language, iso: string) {
  return new Intl.DateTimeFormat(language, { dateStyle: "long", timeZone: "Europe/Rome" }).format(
    new Date(iso),
  );
}
