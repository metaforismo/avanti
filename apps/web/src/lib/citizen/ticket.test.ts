import { describe, expect, it } from "vitest";
import type { CitizenCase } from "@avanti/contracts";
import { ticketNumber as consoleNumber } from "../console/next-up";
import { ticketDocuments, ticketNumber, ticketSteps } from "./ticket";

const office = (name: string) => ({ name }) as CitizenCase["office"];

describe("ticketNumber", () => {
  it.each([
    ["AV-2026-000017", "Milano Centro", "M", "017"],
    ["AV-2026-000123", "CAF di Roma Est", "R", "123"],
    ["AV-2026-004209", "Patronato", "P", "209"],
    ["AV-2026-000009", "Ufficio 'Sant’Anna'", "U", "009"],
  ])("%s at «%s» is the number the console calls", (reference, name, letter, digits) => {
    const data = { reference, office: office(name) };
    expect(ticketNumber(data)).toEqual({ letter, digits });
    // The desk and the phone must show the same number.
    expect(ticketNumber(data)).toEqual(consoleNumber(data as never));
  });

  it("has no letter without an office", () => {
    expect(ticketNumber({ reference: "AV-2026-000042", office: null })).toEqual({
      letter: "",
      digits: "042",
    });
  });
});

type Data = Parameters<typeof ticketSteps>[0];
const item = (id: string, status: string, required = true) =>
  ({ id, status, required, memberId: null }) as unknown as CitizenCase["checklist"][number];
const doc = (checklistItemId: string) =>
  ({ id: `d-${checklistItemId}`, checklistItemId, status: "ready" }) as never;

describe("ticketSteps", () => {
  const states = (data: Data) => ticketSteps(data).map((step) => step.state);

  it("follows the server's step", () => {
    expect(states({ step: "need", checklist: [], documents: [] })).toEqual([
      "current",
      "todo",
      "todo",
      "todo",
    ]);
    expect(states({ step: "interview", checklist: [], documents: [] })).toEqual([
      "done",
      "current",
      "todo",
      "todo",
    ]);
    expect(states({ step: "submitted", checklist: [item("a", "missing")], documents: [] })).toEqual(
      ["done", "done", "done", "done"],
    );
  });

  it("keeps the documents in progress at the summary while some are missing", () => {
    const checklist = [item("a", "missing"), item("b", "verified")];
    expect(states({ step: "review", checklist, documents: [doc("b")] })).toEqual([
      "done",
      "done",
      "current",
      "current",
    ]);
    expect(
      states({ step: "review", checklist: [item("b", "verified")], documents: [doc("b")] }),
    ).toEqual(["done", "done", "done", "current"]);
  });
});

describe("ticketDocuments", () => {
  it("counts only once there is a list to count", () => {
    const checklist = [item("a", "missing"), item("b", "verified"), item("c", "missing", false)];
    expect(ticketDocuments({ step: "interview", checklist, documents: [] })).toBeNull();
    expect(ticketDocuments({ step: "documents", checklist: [], documents: [] })).toBeNull();
    expect(ticketDocuments({ step: "documents", checklist, documents: [doc("b")] })).toEqual({
      ready: 1,
      required: 2,
    });
  });
});
