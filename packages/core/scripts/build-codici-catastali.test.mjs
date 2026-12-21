import { describe, expect, it } from "vitest";
import { encodeComuni, encodeStati, parseCsv } from "./build-codici-catastali.mjs";

const row = (code, name, province, start, end) => ({
  CODCATASTALE: code,
  DENOMINAZIONE_IT: name,
  SIGLAPROVINCIA: province,
  DATAISTITUZIONE: start,
  DATACESSAZIONE: end,
});

describe("build-codici-catastali", () => {
  it("parses quoted CSV fields with commas, quotes and CRLF", () => {
    expect(parseCsv('"A","B"\r\n"1","x, ""y"""\r\n"2",""\n')).toEqual([
      { A: "1", B: 'x, "y"' },
      { A: "2", B: "" },
    ]);
  });

  it("merges identical periods, keeps renames and marks ceased comuni", () => {
    const encoded = encodeComuni([
      row("A014", "ACATE", "RG", "1938-07-09", "9999-12-31"),
      row("A014", "BISCARI", "RG", "1927-01-12", "1937-07-16"),
      row("A014", "BISCARI", "RG", "1937-07-17", "1938-07-08"),
      row("A014", "BISCARI", "SR", "1861-03-17", "1927-01-11"),
      row("A003", "ABBADIA ALPINA", "TO", "1864-04-01", "1928-12-05"),
      row("ND", "NON DISPONIBILE", "", "1861-01-01", "9999-12-31"),
    ]);
    expect(encoded.split("\n")).toEqual([
      "A003;ABBADIA ALPINA,TO;-19281205",
      "A014;BISCARI,SR;19270112,BISCARI,RG;19380709,ACATE,RG",
    ]);
  });

  it("keeps only foreign states with a Z code", () => {
    expect(
      encodeStati([
        { CODAT: "Z404", DENOMINAZIONE: "STATI UNITI D'AMERICA" },
        { CODAT: "", DENOMINAZIONE: "APOLIDE" },
      ]),
    ).toBe("Z404,STATI UNITI D'AMERICA");
  });
});
