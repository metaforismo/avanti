/**
 * Codice fiscale of a natural person (DM 23 dicembre 1976, DPR 605/1973): 16 characters,
 * surname and name letters, year, month letter, day (+40 for women), cadastral code of the
 * birth place and a check character. No I/O: the birth place table is loaded separately.
 */

export type TaxCodeSex = "M" | "F";
export type TaxCodeData = {
  /** Uppercase, without spaces: the code as it goes in the DSU. */
  code: string;
  /** ISO date, century resolved against `today`. */
  birthDate: string;
  sex: TaxCodeSex;
  /** Comune (letter + 3 digits) or foreign state (Z + 3 digits), omocodia already undone. */
  placeCode: string;
  foreign: boolean;
  /** Some digits were replaced by letters (omocodia): the code is valid but unusual. */
  omocode: boolean;
  /** Letters of surname and name, to compare with what the citizen declared. */
  surnameCode: string;
  nameCode: string;
};
export type TaxCodeError = "format" | "date" | "check";
export type TaxCodeResult = { ok: true; data: TaxCodeData } | { ok: false; error: TaxCodeError };

/** Messages safe to show the operator, never the code itself. */
export const taxCodeErrors: Record<TaxCodeError, string> = {
  format:
    "Il codice fiscale ha 16 caratteri: 6 lettere, 2 numeri, 1 lettera, 2 numeri, 1 lettera, 3 numeri e 1 lettera.",
  date: "La data di nascita nel codice fiscale non esiste: controlla i caratteri dal 7° all'11°.",
  check: "Il codice fiscale non torna: controlla l'ultima lettera.",
};

const MONTHS = "ABCDEHLMPRST";
// Omocodia: when two people share a code, the Agenzia replaces digits from the right with
// these letters (0→L … 9→V). Positions 7-8, 10-11, 13-15 (1-based) may carry them.
const OMOCODE_LETTERS = "LMNPQRSTUV";
const OMOCODE_POSITIONS = [6, 7, 9, 10, 12, 13, 14];
const ODD = [
  1, 0, 5, 7, 9, 13, 15, 17, 19, 21, 2, 4, 18, 20, 11, 3, 6, 8, 12, 14, 16, 10, 22, 25, 24, 23,
];
const SHAPE = /^[A-Z]{6}[0-9LMNP-V]{2}[ABCDEHLMPRST][0-9LMNP-V]{2}[A-Z][0-9LMNP-V]{3}[A-Z]$/;

export function normalizeTaxCode(input: string): string {
  return input.replace(/[\s.-]+/g, "").toUpperCase();
}

const value = (char: string) =>
  char >= "0" && char <= "9" ? char.charCodeAt(0) - 48 : char.charCodeAt(0) - 65;

export function taxCodeCheckCharacter(first15: string): string {
  let sum = 0;
  for (let i = 0; i < 15; i++) {
    const v = value(first15[i]!);
    // Positions are 1-based in the rule: odd positions use the conversion table.
    sum += i % 2 === 0 ? ODD[v]! : v;
  }
  return String.fromCharCode(65 + (sum % 26));
}

function decodeOmocode(code: string): string {
  const chars = code.split("");
  for (const position of OMOCODE_POSITIONS) {
    const at = OMOCODE_LETTERS.indexOf(chars[position]!);
    if (at >= 0) chars[position] = String(at);
  }
  return chars.join("");
}

function validDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1) return null;
  if (date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

/**
 * Validates and reads a codice fiscale. `today` (ISO date) resolves the two-digit year: the
 * most recent past year with those digits; `birthYear`, when the citizen gave one, wins if it
 * ends with the same digits (people over 100).
 */
export function parseTaxCode(input: string, today: string, birthYear?: number): TaxCodeResult {
  const code = normalizeTaxCode(input);
  if (!SHAPE.test(code)) return { ok: false, error: "format" };
  if (taxCodeCheckCharacter(code.slice(0, 15)) !== code[15]) return { ok: false, error: "check" };
  const plain = decodeOmocode(code);
  const twoDigits = Number(plain.slice(6, 8));
  const month = MONTHS.indexOf(plain[8]!) + 1;
  const rawDay = Number(plain.slice(9, 11));
  const sex: TaxCodeSex = rawDay > 40 ? "F" : "M";
  const day = rawDay > 40 ? rawDay - 40 : rawDay;
  const currentYear = Number(today.slice(0, 4));
  let year = currentYear - (((((currentYear % 100) - twoDigits) % 100) + 100) % 100);
  if (birthYear && birthYear % 100 === twoDigits && birthYear <= currentYear) year = birthYear;
  // Born later this year than today: same digits, previous century.
  else if ((validDate(year, month, day) ?? "") > today) year -= 100;
  const birthDate = validDate(year, month, day);
  if (!birthDate || birthDate > today) return { ok: false, error: "date" };
  const placeCode = plain.slice(11, 15);
  return {
    ok: true,
    data: {
      code,
      birthDate,
      sex,
      placeCode,
      foreign: placeCode.startsWith("Z"),
      omocode: plain !== code,
      surnameCode: code.slice(0, 3),
      nameCode: code.slice(3, 6),
    },
  };
}

function letters(text: string) {
  const plain = text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z]/g, "");
  return {
    consonants: plain.replace(/[AEIOU]/g, ""),
    vowels: plain.replace(/[^AEIOU]/g, ""),
  };
}

/** The three letters a surname gives in the code: consonants, then vowels, then X. */
export function surnameLetters(surname: string): string {
  const { consonants, vowels } = letters(surname);
  return (consonants + vowels + "XXX").slice(0, 3);
}

/** The three letters a first name gives: 1st, 3rd and 4th consonant when there are four or more. */
export function nameLetters(name: string): string {
  const { consonants, vowels } = letters(name);
  if (consonants.length >= 4) return consonants[0]! + consonants[2]! + consonants[3]!;
  return (consonants + vowels + "XXX").slice(0, 3);
}
