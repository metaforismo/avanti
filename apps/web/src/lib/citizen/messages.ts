import type { Language } from "@avanti/contracts";
import { it, type CitizenMessages, type Widen } from "./messages-core";
import { ar } from "./catalogs/ar";
import { bn } from "./catalogs/bn";
import { en } from "./catalogs/en";
import { es } from "./catalogs/es";
import { fr } from "./catalogs/fr";
import { ro } from "./catalogs/ro";
import { uk } from "./catalogs/uk";

export * from "./messages-core";

/**
 * Every catalog at once, for the console (it prints the citizen's checklist in their language)
 * and the tests. The citizen's pages must not import this module: they load only the language
 * in use (catalog-loader.ts).
 */
export const MESSAGES: Record<Language, Widen<CitizenMessages>> = {
  it,
  en,
  fr,
  es,
  ro,
  uk,
  ar,
  bn,
};

export function messagesFor(language: Language) {
  return MESSAGES[language] ?? it;
}
