import { describe, expect, it } from "vitest";
import type { CaseStatus } from "@avanti/contracts";
import type { Database } from "@avanti/db";
import { CATALOG_VERSION, NEAR_READY_RULES_VERSION, NEAR_READY_SCHEMA_VERSION } from "@avanti/core";
import { blindQuestionAllowed, nearReadyView, type NearReadyViewData } from "./near-ready-view";

const version = "2027-01-15T10:00:00.000Z";
const data = (state: NearReadyViewData["evaluation"]["state"]): NearReadyViewData => ({
  evaluation: {
    id: "evaluation",
    caseId: "case",
    caseVersion: version,
    currentVersion: version,
    checkedAt: version,
    eligible: true,
    mode: "visible",
    state,
    language: "it",
    reading: "ai",
    snapshot: {
      rulesVersion: NEAR_READY_RULES_VERSION,
      catalogVersion: CATALOG_VERSION,
      schemaVersion: NEAR_READY_SCHEMA_VERSION,
      configurationKey: "profile",
      validUntil: "2027-12-31T23:00:00.000Z",
      conditions: {},
      criticalThreshold: 0.98,
      otherThreshold: 0.95,
      fields: [],
      exclusions: [],
      tasks: [],
      durationMs: 0,
    },
    dismissalNote: null,
  },
  policy: { nearReadyMode: "visible" } as NearReadyViewData["policy"],
  blind: null,
});
const view = (
  state: NearReadyViewData["evaluation"]["state"],
  input: Partial<NearReadyViewData> = {},
  row: { status?: CaseStatus; assigneeId?: string | null; contentVersion?: string } = {},
) =>
  nearReadyView(
    undefined as unknown as Database,
    {
      id: "case",
      organizationId: "org",
      contentVersion: version,
      status: "submitted",
      assigneeId: null,
      ...row,
    },
    "op",
    undefined,
    undefined,
    { ...data(state), ...input },
  );
const shadow = { policy: { nearReadyMode: "shadow" } as NearReadyViewData["policy"] };

it("never shows a suggestion withdrawn at the same version as eligible", async () => {
  // The AI profile can change without a new content version.
  expect(await view("withdrawn")).toMatchObject({
    state: "withdrawn",
    result: "not_eligible",
    exclusions: [expect.objectContaining({ code: "stale_version" })],
  });
  expect(await view("suggested")).toMatchObject({ state: "suggested", result: "eligible" });
});

describe("domanda «secondo te è pronta?» solo quando c’è da decidere", () => {
  it.each(["submitted", "in_review"] as const)("la chiede su una pratica %s", async (status) => {
    expect(await view("shadow", shadow, { status })).toMatchObject({
      state: "shadow",
      blindReviewRequired: true,
      result: null,
    });
  });
  it.each(["ready", "closed", "needs_citizen", "intake"] as const)(
    "non la chiede su una pratica %s e non rivela l’esito",
    async (status) => {
      const near = await view("shadow", shadow, { status });
      expect(near).toMatchObject({
        state: "shadow",
        mode: "shadow",
        blindReviewRequired: false,
        evaluationId: null,
        result: null,
        exclusions: [],
        criticalFields: [],
        conditionsMet: [],
      });
    },
  );
  it("non la chiede a chi apre una pratica assegnata a un collega", async () => {
    expect(
      await view("shadow", shadow, { status: "in_review", assigneeId: "colleague" }),
    ).toMatchObject({ blindReviewRequired: false, result: null, state: "shadow" });
    expect(await view("shadow", shadow, { status: "in_review", assigneeId: "op" })).toMatchObject({
      blindReviewRequired: true,
    });
  });
  it("su una pratica pronta superata non propone di ricontrollare per poi chiedere", async () => {
    const stale = await view("shadow", shadow, {
      status: "ready",
      contentVersion: "2027-01-16T10:00:00.000Z",
    });
    expect(stale).toMatchObject({ state: "shadow", blindReviewRequired: false, exclusions: [] });
  });
  it("dopo il proprio giudizio cieco l’esito resta visibile in ogni stato", async () => {
    expect(await view("shadow", { ...shadow, blind: "case" }, { status: "ready" })).toMatchObject({
      result: "eligible",
      blindReviewRequired: false,
    });
  });
  it("la regola vale anche fuori dalla vista", () => {
    expect(blindQuestionAllowed({ status: "submitted", assigneeId: null }, undefined)).toBe(true);
    expect(blindQuestionAllowed({ status: "submitted", assigneeId: "x" }, undefined)).toBe(false);
  });
});
