/**
 * Tiny client-side checks. The server validates everything again with the zod contracts;
 * these only exist to give instant feedback without shipping zod to the browser.
 */

// The pattern of the server's `z.string().email()` (zod 4), so the browser never lets through
// what the server refuses: «ali@caf.it.», «mario..rossi@caf.it», «mário@caf.it».
// validation.test.ts compares the two.
const EMAIL =
  /^(?:[A-Za-z0-9_'+\-]+\.)*[A-Za-z0-9_'+\-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$/;

export const isEmail = (value: string) => value.length <= 200 && EMAIL.test(value);

export const text = (value: FormDataEntryValue | null) =>
  typeof value === "string" ? value.trim() : "";

/** Focuses the first field, in form order, whose `name` has an error. Returns whether any did. */
export function focusFirstError(form: HTMLFormElement, errors: Record<string, string | undefined>) {
  for (const element of Array.from(form.elements)) {
    const name = element.getAttribute("name");
    if (name && errors[name]) {
      (element as HTMLElement).focus();
      return true;
    }
  }
  return Object.values(errors).some(Boolean);
}
