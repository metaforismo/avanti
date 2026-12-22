import type { Member } from "@avanti/contracts";

/*
 * Who a paper belongs to, by name. On its own, without zod: the citizen's page uses it to
 * propose where an uploaded file goes.
 */

export function normalizedName(name: string): string {
  return name.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("it-IT");
}

export function ownerMatches(name: string, member: Member): boolean {
  const normalize = (value: string) =>
    normalizedName(value)
      .normalize("NFD")
      .replace(/(\p{Script=Latin})\p{M}+/gu, "$1")
      .normalize("NFC");
  const fullName = normalize([member.firstName, member.lastName].filter(Boolean).join(" "));
  const actual = normalize(name);
  if (actual === fullName) return true;
  const expectedTokens = fullName.split(" ");
  const actualTokens = new Set(actual.split(" "));
  const expected = new Set(expectedTokens);
  return (
    expectedTokens.every((token) => actualTokens.has(token)) ||
    [...actualTokens].every((token) => expected.has(token))
  );
}
