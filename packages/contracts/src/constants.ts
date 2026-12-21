/**
 * Plain values shared by server and browser. Kept free of zod so client bundles that only
 * need a list of languages or the upload limit don't ship the whole validation library.
 */

export const LANGUAGES = ["it", "en", "fr", "es", "ro", "uk", "ar", "bn"] as const;
export const RTL_LANGUAGES: readonly (typeof LANGUAGES)[number][] = ["ar"];

export const PRACTICE_IDS = [
  "isee_ordinario",
  "isee_universitario",
  "modello_730",
  "red",
  "assegno_unico",
  "successione_semplice",
  "permesso_soggiorno",
  "cittadinanza",
  "naspi",
] as const;

export const UPLOAD_LIMITS = {
  maxBytes: 4 * 1024 * 1024,
  mimeTypes: ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic"],
} as const;

/** Minimum length for operator passwords chosen by people (temporary ones are generated). */
export const PASSWORD_MIN_LENGTH = 12;

/** Most cases an admin can assign in one go: two full queue pages. */
export const ASSIGN_CASES_MAX = 100;

/**
 * Optional on writes that would repeat a visible effect or an AI call. The client generates one
 * per action and sends the same value on every retry of that action; the server answers a
 * retry with the result of the first attempt instead of doing it again (24 hours).
 */
export const IDEMPOTENCY_HEADER = "Idempotency-Key";

/** Kinds of document only (the checklist's own groups): never the name of a document or person. */
export const PILOT_MISSING_GROUPS = [
  "identita",
  "nucleo",
  "casa",
  "redditi",
  "patrimonio_mobiliare",
  "patrimonio_immobiliare",
  "veicoli",
  "lavoro",
  "soggiorno",
  "altro",
] as const;
/** Ten hours: more than any case takes, so a slipped digit is refused. */
export const PILOT_MAX_MINUTES = 600;

/**
 * The office's own number for a case on paper: at most two letters and four digits («B-014»).
 * A name has no digits and a fiscal code has sixteen characters: neither can be written here.
 */
export const PILOT_CODE_PATTERN = /^[A-Z]{0,2}-?\d{1,4}$/;
