import type { OrganizationSettings, UpdateSettingsRequest } from "@avanti/contracts";
import { LIMITS, message, wholeNumber, type NumberKey } from "./settings-limits";

export const TOGGLES = [
  "notifyCitizenSubmission",
  "notifyCitizenReady",
  "notifyCitizenRenewals",
  "notifyOperatorDigest",
  "notifyCitizenReminders",
  "aiCitizenAssistant",
  "aiCopilot",
  "mfaRequired",
  "pilotTimings",
] as const;
type Toggle = (typeof TOGGLES)[number];
const NUMBERS = Object.keys(LIMITS) as NumberKey[];
const PERCENT: readonly NumberKey[] = ["nearReadyCriticalThreshold", "nearReadyOtherThreshold"];

/** The form as it reads on screen: numbers as typed, switches as "on" or "", selects by value. */
export type RawSettings = Record<
  NumberKey | Toggle | "nearReadyMode" | "reminderFirst" | "reminderSecond",
  string
>;
export type SettingsErrors = Partial<Record<NumberKey, string>>;

/** What the form shows for the stored settings. */
export function rawFromSettings(settings: OrganizationSettings): RawSettings {
  const raw = {} as RawSettings;
  for (const key of NUMBERS) {
    const value = settings[key];
    raw[key] =
      value === null ? "" : String(PERCENT.includes(key) ? Math.round(value * 100) : value);
  }
  for (const key of TOGGLES) raw[key] = settings[key] ? "on" : "";
  raw.nearReadyMode = settings.nearReadyMode;
  raw.reminderFirst = String(settings.citizenReminderDays[0] ?? 3);
  raw.reminderSecond = String(settings.citizenReminderDays[1] ?? 0);
  return raw;
}

// «060» and «60» are the same number: only a different value counts as an edit.
const same = (a: string, b: string) =>
  a === b || (/^\d+$/.test(a) && /^\d+$/.test(b) && Number(a) === Number(b));

export function isDirty(saved: OrganizationSettings, raw: RawSettings) {
  const base = rawFromSettings(saved);
  return (Object.keys(base) as (keyof RawSettings)[]).some((key) => !same(raw[key], base[key]));
}

/**
 * The PATCH for what was edited, and nothing else: a field the administrator did not touch is
 * never sent, so it cannot overwrite what another tab saved meanwhile. Each changed field goes
 * with the value it had when the form loaded (`expected`), so the server can refuse a field
 * that someone else changed in the meantime instead of overwriting it.
 */
export function settingsPatch(saved: OrganizationSettings, raw: RawSettings) {
  const base = rawFromSettings(saved);
  const changes: UpdateSettingsRequest = {};
  const expected: UpdateSettingsRequest = {};
  const errors: SettingsErrors = {};
  const change = <K extends keyof UpdateSettingsRequest>(
    key: K,
    value: UpdateSettingsRequest[K],
  ) => {
    changes[key] = value;
    expected[key] = saved[key];
  };
  for (const key of NUMBERS) {
    if (same(raw[key], base[key])) continue;
    const text = raw[key].trim();
    if (key === "baselineMinutesPerCase" && text === "") {
      change(key, null);
      continue;
    }
    const n = wholeNumber(key, text);
    if (n === null) {
      errors[key] = message(key);
      continue;
    }
    change(key, PERCENT.includes(key) ? n / 100 : n);
  }
  for (const key of TOGGLES) {
    if (raw[key] === base[key]) continue;
    change(key, raw[key] === "on");
  }
  if (raw.nearReadyMode !== base.nearReadyMode) {
    change("nearReadyMode", raw.nearReadyMode as OrganizationSettings["nearReadyMode"]);
  }
  if (raw.reminderFirst !== base.reminderFirst || raw.reminderSecond !== base.reminderSecond) {
    const first = Number(raw.reminderFirst);
    const second = Number(raw.reminderSecond);
    change("citizenReminderDays", second ? [first, second] : [first]);
  }
  return { changes, expected, errors };
}

/** The names the form gives to each field of the PATCH. */
export const SETTING_LABELS: Record<string, string> = {
  baselineMinutesPerCase: "Minuti per pratica prima di Avanti",
  linkDays: "Validità dei link per i cittadini",
  retentionDays: "Conservazione dei fascicoli",
  notifyCitizenSubmission: "Ricevuta al cittadino quando invia la pratica",
  notifyCitizenReady: "Avvisa il cittadino quando la pratica è pronta",
  notifyCitizenRenewals: "Invita al rinnovo ISEE chi l’ha chiesto",
  notifyOperatorDigest: "Riepilogo giornaliero agli operatori",
  notifyCitizenReminders: "Ricorda al cittadino l’integrazione richiesta",
  citizenReminderDays: "Promemoria",
  aiCitizenAssistant: "AI per i cittadini",
  aiCopilot: "Copilota per gli operatori",
  nearReadyMode: "Pratica «quasi pronta», modalità",
  nearReadyCriticalThreshold: "Soglia di lettura, dati critici",
  nearReadyOtherThreshold: "Soglia di lettura, altri dati",
  mfaRequired: "Verifica in due passaggi obbligatoria per tutti",
  pilotTimings: "Registro dei tempi",
};

const MODE: Record<OrganizationSettings["nearReadyMode"], string> = {
  off: "Spenta",
  shadow: "In ombra",
  visible: "Visibile agli operatori",
};

/** The value now stored, in the words of the form, for the conflict notice. */
export function describeSetting(key: string, settings: OrganizationSettings): string | null {
  if ((NUMBERS as string[]).includes(key)) {
    const raw = rawFromSettings(settings)[key as NumberKey];
    if (raw === "") return "non indicato";
    const { unit } = LIMITS[key as NumberKey];
    return unit === "%" ? `${raw}%` : `${raw} ${unit === "min" ? "minuti" : unit}`;
  }
  if ((TOGGLES as readonly string[]).includes(key))
    return settings[key as Toggle] ? "attivo" : "spento";
  if (key === "nearReadyMode") return MODE[settings.nearReadyMode];
  if (key === "citizenReminderDays") {
    const [first, second] = settings.citizenReminderDays;
    return second
      ? `dopo ${first} giorni, poi dopo altri ${second}`
      : `dopo ${first} giorni, nessun secondo`;
  }
  return null;
}
