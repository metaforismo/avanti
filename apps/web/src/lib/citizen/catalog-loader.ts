import { useEffect, useState, useSyncExternalStore } from "react";
import type { Language } from "@avanti/contracts";
import { it, type CitizenMessages, type Widen } from "./messages-core";

export type Catalog = Widen<CitizenMessages>;

/*
 * The citizen downloads only the language on screen. Italian is in the bundle; every other
 * catalog is its own chunk. The page that knows the language (the case, the browser's
 * Accept-Language) hands its catalog over with the HTML, so the first paint is already in it.
 */
const loaders: Record<Exclude<Language, "it">, () => Promise<Catalog>> = {
  en: () => import("./catalogs/en").then((module) => module.en),
  fr: () => import("./catalogs/fr").then((module) => module.fr),
  es: () => import("./catalogs/es").then((module) => module.es),
  ro: () => import("./catalogs/ro").then((module) => module.ro),
  uk: () => import("./catalogs/uk").then((module) => module.uk),
  ar: () => import("./catalogs/ar").then((module) => module.ar),
  bn: () => import("./catalogs/bn").then((module) => module.bn),
};

const loaded = new Map<Language, Catalog>([["it", it]]);
const pending = new Map<Language, Promise<Catalog>>();
const listeners = new Set<() => void>();

const notify = () => {
  for (const listener of listeners) listener();
};

export function cachedCatalog(language: Language): Catalog | null {
  return loaded.get(language) ?? null;
}

/** A catalog that came with the page. Idempotent, so it may run during render. */
export function provideCatalog(language: Language, catalog: Catalog) {
  if (!loaded.has(language)) loaded.set(language, catalog);
}

export function loadCatalog(language: Language): Promise<Catalog> {
  const ready = loaded.get(language);
  if (ready) return Promise.resolve(ready);
  let promise = pending.get(language);
  if (!promise) {
    promise = loaders[language as Exclude<Language, "it">]().then(
      (catalog) => {
        loaded.set(language, catalog);
        pending.delete(language);
        notify();
        return catalog;
      },
      (error: unknown) => {
        // A failed chunk can be asked for again when the connection is back.
        pending.delete(language);
        throw error;
      },
    );
    pending.set(language, promise);
  }
  return promise;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * The catalog of `language` once it is here. While it downloads, the one already on screen:
 * a switch never flashes Italian, and the page changes language in one go. Null only before
 * any catalog of the page has been shown (the caller keeps its loading state).
 */
export function useCatalog(language: Language): { m: Catalog; language: Language } | null {
  const read = () => loaded.get(language) ?? null;
  const current = useSyncExternalStore(subscribe, read, read);
  const [shown, setShown] = useState<Language | null>(current ? language : null);
  if (current && shown !== language) setShown(language);
  useEffect(() => {
    if (!current) loadCatalog(language).catch(() => {});
  }, [current, language]);
  if (current) return { m: current, language };
  const previous = shown ? loaded.get(shown) : undefined;
  return previous && shown ? { m: previous, language: shown } : null;
}
