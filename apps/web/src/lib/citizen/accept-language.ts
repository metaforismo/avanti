import type { Language } from "@avanti/contracts";
import { LANGUAGES } from "@avanti/contracts/constants";

/**
 * The first supported language of an Accept-Language header, by preference weight; Italian
 * otherwise. The server's guess of what `browserLanguage()` will say in the phone, so the QR
 * page arrives already in it.
 */
export function acceptedLanguage(header: string | null | undefined): Language {
  if (!header) return "it";
  const ranked = header
    .split(",")
    .map((part, index) => {
      const [tag = "", ...params] = part.trim().split(";");
      const q = params.map((p) => /^\s*q=([\d.]+)\s*$/.exec(p)?.[1]).find(Boolean);
      return { base: tag.slice(0, 2).toLowerCase(), q: q === undefined ? 1 : Number(q), index };
    })
    .filter((entry) => entry.q > 0 && !Number.isNaN(entry.q))
    .sort((a, b) => b.q - a.q || a.index - b.index);
  const found = ranked.find((entry) => (LANGUAGES as readonly string[]).includes(entry.base));
  return (found?.base as Language | undefined) ?? "it";
}
