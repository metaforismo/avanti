import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CaseDossier,
  DsuSheet,
  type ChecklistItem,
  type DocumentSummary,
  type DsuPrefillField,
  type DsuRow,
  type DsuSection,
} from "@avanti/contracts";
import {
  changedSince,
  changedValues,
  clipboardValue,
  isToDo,
  needsAttention,
  nextToDo,
  quadroSummaries,
  tally,
  workSections,
} from "./dsu-workbench";

type Input = Parameters<typeof workSections>[0];
const row = (label: string, value: string | null, source: DsuRow["source"], note?: string) =>
  ({ label, value, source, ...(note ? { note } : {}) }) as DsuRow;
const answer = (questionId = "members") => ({ kind: "answer", questionId }) as const;
const missing = { kind: "missing" } as const;

function dossier(
  sections: (Partial<DsuSection> & { rows: DsuRow[] })[],
  rest: Partial<Pick<CaseDossier, "documents" | "checklist">> = {},
): Input {
  return {
    documents: [],
    checklist: [],
    ...rest,
    dsuSheet: {
      sections: sections.map((section) => ({
        module: "MB.1",
        quadro: "A",
        title: "Nucleo familiare",
        memberId: "m1",
        memberName: "Anna Prova",
        instanceId: null,
        ...section,
      })),
    } as unknown as DsuSheet,
  };
}
const doc = (id: string, rest: Partial<DocumentSummary> = {}) =>
  ({ id, rejectedAt: null, ...rest }) as DocumentSummary;
const item = (id: string, documentIds: string[], memberId: string | null = "m1") =>
  ({ id, requirementId: id.split(":")[0], documentIds, memberId }) as ChecklistItem;
const fieldsOf = (input: Input, proposals: DsuPrefillField[] = []) =>
  workSections(input, proposals).flatMap((section) => section.fields);

describe("clipboardValue", () => {
  it.each([
    ["Data di nascita", "1985-01-01", "01/01/1985"],
    ["Data di registrazione", "3.2.2024", "03/02/2024"],
    ["Saldo al 31 dicembre", "€ 1.234.567,5", "1234567,50"],
    ["Saldo al 31 dicembre", "1234.56", "1234,56"],
    ["Saldo al 31 dicembre", "12.345", "12345,00"],
    ["Saldo al 31 dicembre", "0,00", "0,00"],
    ["Valore", "250 €", "250,00"],
    // Not amounts: a house number, a postcode, a registration number.
    ["Numero civico", "12", "12"],
    ["CAP", "00184", "00184"],
    ["Identificativo rapporto", "100.123", "100.123"],
    ["Serie", "1T", "1T"],
    ["Comune o Stato estero di nascita", "REGGIO NELL'EMILIA (RE)", "REGGIO NELL'EMILIA"],
    ["Comune o Stato estero di nascita", "ALBANIA", "ALBANIA"],
    ["Codice fiscale", "smppsn85 a01f205l", "SMPPSN85A01F205L"],
    ["Telefono (facoltativo)", "+39 333 12.34-567", "+393331234567"],
    // A line break pasted into a form can submit it; a zero-width character breaks a search.
    ["Cognome", " De\u200b\n Luca\t", "De Luca"],
  ])("%s: %j → %j", (label, value, expected) => {
    expect(clipboardValue(label, value)).toBe(expected);
  });
});

describe("workSections", () => {
  it("tells what each field asks for, and never offers an unconfirmed value to copy", () => {
    const proposal = {
      sectionId: "FC2:m1:account_0",
      label: "Saldo al 31 dicembre",
      fieldId: "f",
      value: 1200.5,
      documentId: "d1",
      page: 2,
      confidence: 0.9,
      note: null,
    };
    const fields = fieldsOf(
      dossier(
        [
          {
            quadro: "FC2",
            instanceId: "account_0",
            rows: [
              row("Saldo al 31 dicembre", null, {
                kind: "document",
                documentId: "d1",
                checklistItemId: "account_balance:account_0_m1",
              }),
              row("Giacenza media", null, missing),
              row("Tipo rapporto", null, { kind: "caf" }, "Nota"),
              row("Rapporti finanziari", "Nessuno", answer("accounts_count")),
              row(
                "Valore",
                null,
                { kind: "missing", checklistItemId: "investment:account_0_m1" },
                "Verificare il documento prima di usare il dato.",
              ),
            ],
          },
        ],
        { documents: [doc("d1")] },
      ),
      [proposal],
    );
    expect(fields.map((field) => [field.state, field.copy])).toEqual([
      ["ai", null],
      ["missing", null],
      ["caf", null],
      ["none", null],
      ["doubt", null],
    ]);
    expect(fields[0]!.document).toEqual({ id: "d1", page: 2, role: "source" });
    expect(fields.filter(isToDo)).toHaveLength(1);
    expect(fields.filter(needsAttention)).toHaveLength(3);
  });

  it("keeps a surname «Nessuno» as a value, and doubts what the notes doubt", () => {
    const fields = fieldsOf(
      dossier([
        {
          rows: [
            row("Cognome", "Nessuno", answer()),
            row("Codice fiscale", "SMPPSN85A01F205L", { kind: "operator" }, "Non corrispondono"),
            row("Data di nascita", "01/01/1985", { kind: "tax_code" }),
            row("E-mail (facoltativa)", "a@example.invalid", answer("contact"), "Da confermare"),
            row("Relazione con il dichiarante", "D", answer(), "Il CAF conferma il ruolo."),
            row("Nucleo da verificare (supporto Avanti)", "Sì", answer("household_exceptions")),
          ],
        },
      ]),
    );
    expect(fields.map((field) => field.state)).toEqual([
      "ready",
      "doubt",
      "ready",
      "doubt",
      "ready",
      "doubt",
    ]);
    expect(fields[0]!.copy).toBe("Nessuno");
    // A hint of Avanti is not a field of the form.
    expect(fields[5]!.copy).toBeNull();
  });

  it("shows the file a value can be checked on, never as its source", () => {
    const input = dossier([{ rows: [row("Cognome", "Prova", answer())] }], {
      documents: [doc("old"), doc("new"), doc("refused", { rejectedAt: "2026-12-01T00:00:00Z" })],
      checklist: [item("identity:m1", ["old", "new", "refused"])],
    });
    expect(fieldsOf(input)[0]!.document).toEqual({ id: "new", page: null, role: "check" });
  });

  it("asks for the fiscal code and a missing surname once, in quadro A", () => {
    const rows = [
      row("Cognome", null, missing),
      row("Codice fiscale", null, missing),
      row("Nome", "Anna", answer()),
    ];
    const [inA, inFc1] = workSections(dossier([{ rows }, { quadro: "FC1", rows }]));
    expect(inA!.fields.map((field) => field.edit)).toEqual(["lastName", "taxCode", null]);
    expect(inFc1!.fields.every((field) => field.edit === null)).toBe(true);
  });

  it("gives every field of a real sheet its own id, without a personal value in it", () => {
    const sheet = DsuSheet.parse(
      JSON.parse(
        readFileSync(
          new URL("../../../../../docs/verification/dsu-sheet-demo.json", import.meta.url),
          "utf8",
        ),
      ),
    );
    const fields = fieldsOf({ dsuSheet: sheet, documents: [], checklist: [] });
    expect(new Set(fields.map((field) => field.id)).size).toBe(fields.length);
    for (const field of fields) expect(field.id).not.toMatch(/esempio|persona9|fineco/i);
  });
});

describe("the walk", () => {
  const fields = fieldsOf(
    dossier([
      {
        rows: [
          row("Cognome", "Prova", answer()),
          row("Via", null, missing),
          row("CAP", null, missing),
          row("Nome", "Anna", answer()),
          row("Sesso", "F", { kind: "tax_code" }),
        ],
      },
    ]),
  );
  const [surname, , , name, sex] = fields;

  it("says how many missing fields it passed over", () => {
    expect(nextToDo(fields, surname!.id, new Set([surname!.id]))).toEqual({
      field: name,
      skipped: 2,
    });
  });

  it("comes back for what was left behind, then stops", () => {
    expect(nextToDo(fields, sex!.id, new Set([sex!.id, surname!.id])).field).toBe(name);
    const all = new Set([surname!.id, name!.id, sex!.id]);
    expect(nextToDo(fields, sex!.id, all).field).toBeNull();
    expect(nextToDo([], null, all).field).toBeNull();
  });

  it("starts from the first field, and finds the only one left even when it is the current", () => {
    expect(nextToDo(fields, null, new Set()).field).toBe(surname);
    expect(nextToDo(fields, "gone", new Set([surname!.id])).field).toBe(name);
  });

  it("counts per quadro with every person together", () => {
    const [a] = quadroSummaries(
      workSections(
        dossier([
          { rows: [row("Nome", "Anna", answer()), row("CAP", null, missing)] },
          { memberId: "m2", rows: [row("Nome", "Bea", answer())] },
        ]),
      ),
      new Set(["A:m2:main:nome"]),
    );
    expect(a).toMatchObject({ quadro: "A", toDo: 2, done: 1, missing: 1 });
    expect(tally([])).toMatchObject({ toDo: 0, done: 0 });
  });
});

describe("values that change after the copy", () => {
  const of = (value: string | null) =>
    fieldsOf(dossier([{ rows: [row("Nome", value, value ? answer() : missing)] }]));

  it("asks for the copy again only when a copied value is another one", () => {
    expect(changedValues(of("Anna"), of("Ana"))).toEqual(["A:m1:main:nome"]);
    expect(changedValues(of("Anna"), of("Anna"))).toEqual([]);
    // Read on the document and typed by hand: finding the value later changes nothing.
    expect(changedValues(of(null), of("Anna"))).toEqual([]);
  });

  it("notices answers changed after the last copy, not views or notes", () => {
    const at = "2026-12-21T10:00:00.000Z";
    const later = "2026-12-21T10:00:01.000Z";
    expect(changedSince([{ type: "answer.edited", at: later }], at)).toBe(true);
    expect(changedSince([{ type: "answer.corrected", at: later }], at)).toBe(true);
    expect(changedSince([{ type: "answer.edited", at }], at)).toBe(false);
    expect(changedSince([{ type: "case.viewed", at: later }], at)).toBe(false);
    expect(changedSince([{ type: "answer.edited", at: later }], null)).toBe(false);
  });
});
