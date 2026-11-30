import { describe, expect, it } from "vitest";
import { CitizenContact } from "@avanti/contracts";
import { isEmail } from "./validation";

// What people actually type, typos included: the browser and the server must give one answer.
const SAMPLES = [
  "mario.rossi@caf.it",
  "m.rossi+pratica@caf-milano.it",
  "o'brien@example.co.uk",
  "MARIO@CAF.IT",
  "a@b.co",
  "ali@caf.it.",
  "mario..rossi@caf.it",
  ".mario@caf.it",
  "mario.@caf.it",
  "mário@caf.it",
  "mario@càf.it",
  "mario@caf",
  "mario@caf.i",
  "mario@-caf.it",
  "mario rossi@caf.it",
  "mario@@caf.it",
  "@caf.it",
  "mario@",
  `${"a".repeat(192)}@caf.it`,
  `${"a".repeat(193)}@caf.it`,
];

describe("isEmail", () => {
  it.each(SAMPLES)("agrees with the server on %s", (value) => {
    expect(isEmail(value)).toBe(CitizenContact.shape.email.safeParse(value).success);
  });
});
