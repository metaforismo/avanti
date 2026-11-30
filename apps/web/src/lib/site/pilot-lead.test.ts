import { PilotLeadRequest } from "@avanti/contracts";
import { describe, expect, it } from "vitest";
import { firstLeadField, LEAD_MAX_LENGTH, leadErrors, leadFromForm } from "./pilot-lead";

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

const VALID = {
  name: "Anna Bianchi",
  organization: "CAF di prova",
  email: "anna@caf.it",
  privacyAccepted: "on",
};

const check = (fields: Record<string, string>) => {
  const result = PilotLeadRequest.safeParse(leadFromForm(form(fields)));
  return result.success ? {} : leadErrors(result.error.issues);
};

describe("pilot lead", () => {
  it("accepts what the API accepts, optional fields left empty", () => {
    expect(check({ ...VALID, phone: "", role: "  ", offices: "", message: "" })).toEqual({});
  });

  // QA-06: addresses a loose pattern lets through and the contract refuses.
  it.each(["ali@caf.it.", "mario..rossi@caf.it", "mário@caf.it", "anna@caf"])(
    "names the email field for %s",
    (email) => {
      const errors = check({ ...VALID, email });
      expect(Object.keys(errors)).toEqual(["email"]);
    },
  );

  it("names each refused field once, in the form's order", () => {
    const errors = check({ name: "A", organization: "", email: "x", offices: "0" });
    expect(Object.keys(errors)).toEqual([
      "name",
      "organization",
      "email",
      "offices",
      "privacyAccepted",
    ]);
    expect(firstLeadField(errors)).toBe("name");
  });

  it("refuses what the fields' limits would cut, and a line break in a one-line field", () => {
    expect(check({ ...VALID, phone: "1".repeat(LEAD_MAX_LENGTH.phone + 1) })).toHaveProperty(
      "phone",
    );
    expect(check({ ...VALID, role: "Responsabile\nsede" })).toHaveProperty("role");
    expect(check({ ...VALID, offices: "tre" })).toHaveProperty("offices");
  });

  it("gives no field for a filled honeypot", () => {
    expect(check({ ...VALID, website: "https://spam.example" })).toEqual({});
  });
});
