import { UpdateSettingsRequest, type OrganizationSettings } from "@avanti/contracts";

export type SettingKey = keyof UpdateSettingsRequest;

/**
 * The settings PATCH with what the client read before editing, field by field. The contract's
 * request strips unknown keys, so `expected` stays optional: a client that does not send it
 * keeps working, but cannot resume a suspended «quasi pronta» (see `planSettingsPatch`).
 */
export const SettingsPatch = UpdateSettingsRequest.extend({
  expected: UpdateSettingsRequest.optional(),
});

const LABELS: Record<SettingKey, string> = {
  baselineMinutesPerCase: "Minuti per pratica prima di Avanti",
  linkDays: "Validità dei link per i cittadini",
  retentionDays: "Conservazione dei fascicoli",
  notifyCitizenSubmission: "Ricevuta al cittadino",
  notifyCitizenReady: "Avviso di pratica pronta",
  notifyCitizenRenewals: "Invito al rinnovo ISEE",
  notifyOperatorDigest: "Riepilogo giornaliero agli operatori",
  notifyCitizenReminders: "Promemoria dell'integrazione",
  citizenReminderDays: "Promemoria",
  aiCitizenAssistant: "AI per i cittadini",
  aiCopilot: "Copilota per gli operatori",
  nearReadyMode: "Modalità della pratica quasi pronta",
  nearReadyCriticalThreshold: "Soglia di lettura, dati critici",
  nearReadyOtherThreshold: "Soglia di lettura, altri dati",
  mfaRequired: "Verifica in due passaggi obbligatoria",
};

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export type SettingsPlan =
  | { kind: "conflict"; message: string; fields: Partial<Record<SettingKey, string>> }
  | { kind: "apply"; changes: UpdateSettingsRequest; resume: boolean };

/**
 * Decides what a PATCH changes. Pure: `current` is the row as locked by the transaction.
 *
 * - A field equal to what is stored is not a change, so it is never recorded as a decision.
 * - A field the client read with a different value than the one stored now was changed by
 *   someone else in the meantime: the whole request is refused rather than overwriting it.
 * - Choosing «visible» again after the automatic suspension resumes the suggestion, and is
 *   recorded as the administrator's decision. It counts only when the client says it saw the
 *   suspended mode: a form opened before the suspension, still showing «visible», must not
 *   turn a save of another field into a resume of a safety control.
 */
export function planSettingsPatch(
  current: OrganizationSettings,
  patch: UpdateSettingsRequest & { expected?: UpdateSettingsRequest | undefined },
): SettingsPlan {
  const { expected, ...input } = patch;
  const keys = (Object.keys(input) as SettingKey[]).filter((key) => input[key] !== undefined);
  const changed = keys.filter((key) => !same(input[key], current[key]));
  const fields: Partial<Record<SettingKey, string>> = {};
  for (const key of changed) {
    if (expected && expected[key] !== undefined && !same(expected[key], current[key]))
      fields[key] = "Cambiato nel frattempo da un altro amministratore o da un'altra scheda.";
  }
  const suspended = current.nearReadySuspendedAt !== null;
  const resume =
    suspended && changed.includes("nearReadyMode") && input.nearReadyMode === "visible";
  if (resume && !fields.nearReadyMode && expected?.nearReadyMode === undefined)
    fields.nearReadyMode = "Sospesa dopo un errore grave: ricarica la pagina e sceglila di nuovo.";
  if (suspended && fields.nearReadyMode && expected?.nearReadyMode !== undefined)
    fields.nearReadyMode = "Sospesa nel frattempo dopo un errore grave segnalato da un operatore.";
  const conflicts = Object.keys(fields) as SettingKey[];
  if (conflicts.length)
    return {
      kind: "conflict",
      message: `Nel frattempo qualcuno ha cambiato ${conflicts.map((key) => `«${LABELS[key]}»`).join(", ")}. Nessuna modifica salvata: controlla i valori attuali e salva di nuovo.`,
      fields,
    };
  const changes = Object.fromEntries(
    changed.map((key) => [key, input[key]]),
  ) as UpdateSettingsRequest;
  return { kind: "apply", changes, resume };
}
