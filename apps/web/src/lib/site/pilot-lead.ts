import type { PilotLeadRequest } from "@avanti/contracts";

/*
 * The pilot form, read the same way in the browser (components/landing/pilot-form.tsx) and in
 * the plain POST that works without JavaScript (app/(site)/pilota/invia/route.ts). Both check
 * it with the contract the API uses, so a value the browser lets through is never refused later
 * without saying which field.
 */

export const LEAD_FIELDS = [
  "name",
  "organization",
  "email",
  "phone",
  "role",
  "offices",
  "message",
  "privacyAccepted",
] as const;
export type LeadField = (typeof LEAD_FIELDS)[number];
export type LeadErrors = Partial<Record<LeadField, string>>;

export const LEAD_LABELS: Record<LeadField, string> = {
  name: "Nome e cognome",
  organization: "CAF o patronato",
  email: "Email di lavoro",
  phone: "Telefono",
  role: "Ruolo",
  offices: "Quanti sportelli?",
  message: "Cosa vi fa perdere più tempo oggi?",
  privacyAccepted: "Consenso",
};

export const LEAD_MESSAGES: Record<LeadField, string> = {
  name: "Scrivete nome e cognome.",
  organization: "Scrivete il nome del CAF o del patronato.",
  email: "Controllate l’indirizzo email, per esempio nome@caf.it.",
  phone: "Controllate il numero: al massimo 30 caratteri, su una riga.",
  role: "Scrivete il ruolo su una riga, al massimo 120 caratteri.",
  offices: "Indicate un numero di sportelli tra 1 e 5000.",
  message: "Il messaggio può avere al massimo 2000 caratteri.",
  privacyAccepted: "Serve il consenso per potervi ricontattare.",
};

/** The limits of the contract, for the fields' `maxLength` (packages/contracts, PilotLeadRequest). */
export const LEAD_MAX_LENGTH = {
  name: 120,
  organization: 160,
  email: 200,
  phone: 30,
  role: 120,
  message: 2000,
} as const;

export type LeadInput = Omit<PilotLeadRequest, "privacyAccepted"> & { privacyAccepted: boolean };

const text = (value: FormDataEntryValue | null) => (typeof value === "string" ? value.trim() : "");

/** The request as the API reads it, from the form's fields. */
export function leadFromForm(form: FormData): LeadInput {
  const offices = text(form.get("offices"));
  return {
    name: text(form.get("name")),
    organization: text(form.get("organization")),
    role: text(form.get("role")) || undefined,
    email: text(form.get("email")),
    phone: text(form.get("phone")) || undefined,
    offices: offices ? Number(offices) : undefined,
    message: text(form.get("message")) || undefined,
    privacyAccepted: form.get("privacyAccepted") === "on",
    website: text(form.get("website")) || undefined,
  };
}

export const isLeadField = (key: unknown): key is LeadField =>
  typeof key === "string" && (LEAD_FIELDS as readonly string[]).includes(key);

/** One message per field, in the form's order, from the contract's issues. */
export function leadErrors(issues: readonly { path: readonly PropertyKey[] }[]): LeadErrors {
  const errors: LeadErrors = {};
  for (const field of LEAD_FIELDS) {
    if (issues.some((issue) => issue.path[0] === field)) errors[field] = LEAD_MESSAGES[field];
  }
  return errors;
}

/** The first field of the form with an error, if any. */
export const firstLeadField = (errors: LeadErrors) => LEAD_FIELDS.find((field) => errors[field]);
