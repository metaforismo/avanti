import { describe, expect, it } from "vitest";
import { OrganizationSettings } from "@avanti/contracts";
import { describeSetting, isDirty, rawFromSettings, settingsPatch } from "./settings-diff";

const saved = OrganizationSettings.parse({
  baselineMinutesPerCase: null,
  linkDays: 60,
  retentionDays: 180,
  nearReadyCriticalThreshold: 0.985,
  nearReadyMode: "visible",
});

describe("settingsPatch", () => {
  it("sends nothing for a form left as it was", () => {
    const raw = rawFromSettings(saved);
    expect(isDirty(saved, raw)).toBe(false);
    expect(settingsPatch(saved, raw)).toEqual({ changes: {}, expected: {}, errors: {} });
  });

  it("sends only the edited field, with the value it had when the form loaded", () => {
    const raw = { ...rawFromSettings(saved), retentionDays: "181" };
    expect(settingsPatch(saved, raw)).toEqual({
      changes: { retentionDays: 181 },
      expected: { retentionDays: 180 },
      errors: {},
    });
  });

  it("never rounds an untouched threshold: 98,5% stays 0.985 on the server", () => {
    const raw = { ...rawFromSettings(saved), linkDays: "30" };
    expect(raw.nearReadyCriticalThreshold).toBe("99");
    expect(settingsPatch(saved, raw).changes).toEqual({ linkDays: 30 });
  });

  it("treats a leading zero as the same number", () => {
    const raw = { ...rawFromSettings(saved), linkDays: "060" };
    expect(isDirty(saved, raw)).toBe(false);
    expect(settingsPatch(saved, raw).changes).toEqual({});
  });

  it("validates only what changed", () => {
    const odd = { ...saved, nearReadyOtherThreshold: 0.5 };
    const raw = { ...rawFromSettings(odd), linkDays: "0" };
    expect(settingsPatch(odd, raw).errors).toEqual({ linkDays: expect.any(String) });
  });

  it("clearing the baseline sends null; switches, mode and reminders by value", () => {
    const withBaseline = { ...saved, baselineMinutesPerCase: 45 };
    const raw = {
      ...rawFromSettings(withBaseline),
      baselineMinutesPerCase: "",
      aiCopilot: "",
      nearReadyMode: "off",
      reminderSecond: "0",
    };
    expect(settingsPatch(withBaseline, raw)).toEqual({
      changes: {
        baselineMinutesPerCase: null,
        aiCopilot: false,
        nearReadyMode: "off",
        citizenReminderDays: [3],
      },
      expected: {
        baselineMinutesPerCase: 45,
        aiCopilot: true,
        nearReadyMode: "visible",
        citizenReminderDays: [3, 4],
      },
      errors: {},
    });
  });
});

it("the register of times starts off and is sent only when its switch moves", () => {
  const raw = rawFromSettings(saved);
  expect(raw.pilotTimings).toBe("");
  expect(settingsPatch(saved, { ...raw, pilotTimings: "on" })).toEqual({
    changes: { pilotTimings: true },
    expected: { pilotTimings: false },
    errors: {},
  });
});

describe("describeSetting", () => {
  it("says the stored value in the form's words", () => {
    expect(describeSetting("linkDays", saved)).toBe("60 giorni");
    expect(describeSetting("baselineMinutesPerCase", saved)).toBe("non indicato");
    expect(describeSetting("nearReadyCriticalThreshold", saved)).toBe("99%");
    expect(describeSetting("nearReadyMode", { ...saved, nearReadyMode: "shadow" })).toBe(
      "In ombra",
    );
    expect(describeSetting("aiCopilot", saved)).toBe("attivo");
    expect(describeSetting("citizenReminderDays", saved)).toBe("dopo 3 giorni, poi dopo altri 4");
    expect(describeSetting("unknown", saved)).toBeNull();
  });
});
