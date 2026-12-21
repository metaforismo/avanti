import { describe, expect, it } from "vitest";
import {
  nameLetters,
  normalizeTaxCode,
  parseTaxCode,
  surnameLetters,
  taxCodeCheckCharacter,
  taxCodeErrors,
} from "./codice-fiscale";
import { lookupBirthPlace } from "./codici-catastali";

const today = "2026-12-02";
const ok = (input: string, birthYear?: number) => {
  const result = parseTaxCode(input, today, birthYear);
  if (!result.ok) throw new Error(`atteso valido: ${result.error}`);
  return result.data;
};

describe("parseTaxCode", () => {
  it("reads date, sex and place from a known example", () => {
    expect(ok("RSSMRA85T10A562S")).toMatchObject({
      code: "RSSMRA85T10A562S",
      birthDate: "1985-12-10",
      sex: "M",
      placeCode: "A562",
      foreign: false,
      omocode: false,
      surnameCode: "RSS",
      nameCode: "MRA",
    });
  });

  it("accepts lowercase, spaces and dots as typed or pasted", () => {
    expect(ok(" rss mra 85t10 a562s ").code).toBe("RSSMRA85T10A562S");
    expect(normalizeTaxCode("rss.mra-85t10\ta562s")).toBe("RSSMRA85T10A562S");
  });

  it("undoes omocodia in date and place, keeping the code as written", () => {
    // 8→U 5→R 1→M 0→L in the date, then 5→R 6→S 2→N in the place.
    const date = ok("RSSMRAURTMLA562P");
    expect(date).toMatchObject({ birthDate: "1985-12-10", placeCode: "A562", omocode: true });
    expect(date.code).toBe("RSSMRAURTMLA562P");
    expect(ok("RSSMRAURTMLARSNL")).toMatchObject({
      birthDate: "1985-12-10",
      placeCode: "A562",
      omocode: true,
    });
    expect(ok("RSSMRA85T10A56NH")).toMatchObject({ placeCode: "A562", omocode: true });
    // The letter of the place is never a substitute: a Q there is just another (unknown) code.
    expect(ok("RSSMRAURTMLQRSNB").placeCode).toBe("Q562");
  });

  it("handles 29 February only in leap years, women with day + 40", () => {
    expect(ok("BNCLRA00B69F205K")).toMatchObject({ birthDate: "2000-02-29", sex: "F" });
    const notLeap = parseTaxCode("BNCLRA97B69F205L", today);
    expect(notLeap).toEqual({ ok: false, error: "date" });
    // 1900 was not a leap year: a declared year of 1900 makes 00B69 impossible.
    expect(parseTaxCode("BNCLRA00B69F205K", today, 1900)).toEqual({ ok: false, error: "date" });
  });

  it("resolves the century against today and the declared year", () => {
    expect(ok("VRDGPP24E41L219O").birthDate).toBe("2024-05-01");
    expect(ok("VRDGPP24E41L219O", 1924).birthDate).toBe("1924-05-01");
    // A declared year with other digits is a mismatch to show, not a reason to change century.
    expect(ok("VRDGPP24E41L219O", 1985).birthDate).toBe("2024-05-01");
    // Later this year than today: the previous century.
    expect(ok("XXXXXX26T15H501V").birthDate).toBe("1926-12-15");
  });

  it("recognizes a birth abroad", () => {
    expect(ok("SMTJHN90A01Z404M")).toMatchObject({ foreign: true, placeCode: "Z404" });
  });

  it("refuses a wrong check character without reading anything else", () => {
    expect(parseTaxCode("RSSMRA85T10A562T", today)).toEqual({ ok: false, error: "check" });
    expect(taxCodeErrors.check).toBe("Il codice fiscale non torna: controlla l'ultima lettera.");
  });

  it("refuses wrong shapes before the check character", () => {
    for (const input of [
      "",
      "RSSMRA85T10A562",
      "RSSMRA85T10A562SX",
      "RSSMRA85Z10A562S",
      "12345678901",
      "RSSMRA85T10A56ÈS",
      "RSSMRA8OT10A562S",
    ])
      expect(parseTaxCode(input, today)).toEqual({ ok: false, error: "format" });
  });

  it("refuses impossible days and months", () => {
    const withCheck = (first15: string) => first15 + taxCodeCheckCharacter(first15);
    expect(parseTaxCode(withCheck("RSSMRA85T32A562"), today)).toEqual({ ok: false, error: "date" });
    expect(parseTaxCode(withCheck("RSSMRA85T00A562"), today)).toEqual({ ok: false, error: "date" });
    expect(parseTaxCode(withCheck("RSSMRA85T72A562"), today)).toEqual({ ok: false, error: "date" });
    expect(parseTaxCode(withCheck("RSSMRA85D31A562"), today)).toEqual({ ok: false, error: "date" });
  });
});

describe("name letters", () => {
  it("follows the rule for surnames and names", () => {
    expect(surnameLetters("Rossi")).toBe("RSS");
    expect(surnameLetters("Fo")).toBe("FOX");
    expect(surnameLetters("D'Àlba")).toBe("DLB");
    expect(surnameLetters("De Luca")).toBe("DLC");
    expect(nameLetters("Mario")).toBe("MRA");
    expect(nameLetters("Gianfranco")).toBe("GFR");
    expect(nameLetters("Ada")).toBe("DAA");
    expect(nameLetters("Lù")).toBe("LUX");
  });
});

describe("lookupBirthPlace", () => {
  it("finds comuni, states and the name in use at the birth date", () => {
    expect(lookupBirthPlace("F205", "1985-01-01")).toMatchObject({
      kind: "comune",
      name: "MILANO",
      province: "MI",
      ceased: false,
      currentName: null,
    });
    expect(lookupBirthPlace("A014", "1930-01-01")).toMatchObject({
      name: "BISCARI",
      province: "RG",
      currentName: "ACATE",
    });
    expect(lookupBirthPlace("A014", "1990-01-01")).toMatchObject({
      name: "ACATE",
      currentName: null,
    });
    expect(lookupBirthPlace("A003", "1920-01-01")).toMatchObject({ ceased: true });
    expect(lookupBirthPlace("Z404", "1990-01-01")).toEqual({
      kind: "estero",
      name: "STATI UNITI D'AMERICA",
      province: null,
      ceased: false,
      currentName: null,
    });
  });

  it("returns null for codes outside the tables", () => {
    expect(lookupBirthPlace("Z999", "1990-01-01")).toBeNull();
    expect(lookupBirthPlace("A000", "1990-01-01")).toBeNull();
  });
});
