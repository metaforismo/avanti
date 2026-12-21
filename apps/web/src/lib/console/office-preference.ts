// The office an operator works at, remembered per operator on this browser: at a desk in Loreto
// the queue and «Avanti!» open on Loreto every morning. localStorage, not sessionStorage, so it
// outlives the browser session; it holds office ids only, no personal data.
const KEY = "avanti:queue-office";

type Stored = { last: string | null; byOperator: Record<string, string> };

function readAll(): Stored {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const { last, byOperator } = parsed as Partial<Stored>;
      const clean: Record<string, string> = {};
      if (byOperator && typeof byOperator === "object")
        for (const [id, office] of Object.entries(byOperator))
          if (typeof office === "string") clean[id] = office;
      return { last: typeof last === "string" ? last : null, byOperator: clean };
    }
  } catch {
    // Blocked or damaged storage: no preference, every office.
  }
  return { last: null, byOperator: {} };
}

/** The office this operator last chose: an id, "" for every office, null if never chosen. */
export function readOfficePreference(operatorId: string): string | null {
  return readAll().byOperator[operatorId] ?? null;
}

/**
 * The last operator's choice, for the requests the console starts before it knows who signed
 * in. A guess: if someone else signs in, the page asks again with their own office.
 */
export function lastOfficePreference(): string | null {
  const all = readAll();
  return all.last ? (all.byOperator[all.last] ?? null) : null;
}

export function saveOfficePreference(operatorId: string, officeId: string) {
  const all = readAll();
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify({
        last: operatorId,
        byOperator: { ...all.byOperator, [operatorId]: officeId },
      }),
    );
  } catch {
    // Private mode: the choice lasts as long as the address bar keeps it.
  }
}

/**
 * The office the queue shows. With one office there is nothing to choose. A link that names an
 * office wins; otherwise the operator's own last choice. An office that no longer exists, or
 * belongs to another organization, means every office.
 */
export function resolveOffice({
  linked,
  preferred,
  offices,
}: {
  linked: string | null;
  preferred: string | null;
  offices: readonly { id: string }[];
}): string {
  if (offices.length < 2) return "";
  const known = (id: string | null) => (id && offices.some((o) => o.id === id) ? id : "");
  return linked !== null && linked !== "" ? known(linked) : known(preferred);
}
