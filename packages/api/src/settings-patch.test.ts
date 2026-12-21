import { describe, expect, it } from "vitest";
import { OrganizationSettings, PatchSettingsRequest } from "@avanti/contracts";
import { planSettingsPatch } from "./settings-patch";

const base = OrganizationSettings.parse({
  baselineMinutesPerCase: null,
  linkDays: 60,
  retentionDays: 180,
});
const suspended = {
  ...base,
  nearReadyMode: "shadow" as const,
  nearReadySuspendedAt: "2027-06-01T10:00:00.000Z",
};

describe("planSettingsPatch", () => {
  it("drops fields equal to what is stored, arrays and nulls included", () => {
    expect(
      planSettingsPatch(base, {
        citizenReminderDays: [3, 4],
        baselineMinutesPerCase: null,
        linkDays: 30,
      }),
    ).toEqual({ kind: "apply", changes: { linkDays: 30 }, resume: false });
  });
  it("ignores the expected value of a field that is not changing", () => {
    expect(planSettingsPatch(base, { linkDays: 60, expected: { linkDays: 7 } })).toEqual({
      kind: "apply",
      changes: {},
      resume: false,
    });
  });
  it("names the suspension when a form that saw «visible» changes the mode", () => {
    const plan = planSettingsPatch(suspended, {
      nearReadyMode: "off",
      expected: { nearReadyMode: "visible" },
    });
    expect(plan).toMatchObject({
      kind: "conflict",
      fields: { nearReadyMode: expect.stringMatching(/Sospesa nel frattempo/) },
    });
    expect(plan.kind === "conflict" && plan.message).toMatch(/quasi pronta/);
  });
  it("turning it off after the suspension is not a resume", () => {
    expect(
      planSettingsPatch(suspended, { nearReadyMode: "off", expected: { nearReadyMode: "shadow" } }),
    ).toEqual({ kind: "apply", changes: { nearReadyMode: "off" }, resume: false });
  });
  it("a resume needs the client to say which mode it saw", () => {
    expect(planSettingsPatch(suspended, { nearReadyMode: "visible" }).kind).toBe("conflict");
    expect(
      planSettingsPatch(suspended, {
        nearReadyMode: "visible",
        expected: { nearReadyMode: "shadow" },
      }),
    ).toEqual({ kind: "apply", changes: { nearReadyMode: "visible" }, resume: true });
  });
  it("«visible» without a suspension is an ordinary change", () => {
    expect(planSettingsPatch(base, { nearReadyMode: "visible" })).toEqual({
      kind: "apply",
      changes: { nearReadyMode: "visible" },
      resume: false,
    });
  });
});

describe("PatchSettingsRequest", () => {
  it("validates the expected values like the fields themselves", () => {
    expect(
      PatchSettingsRequest.safeParse({ linkDays: 30, expected: { linkDays: 0 } }).success,
    ).toBe(false);
    expect(
      PatchSettingsRequest.parse({ linkDays: 30, expected: { linkDays: 60, extra: 1 } }),
    ).toEqual({
      linkDays: 30,
      expected: { linkDays: 60 },
    });
  });
});
