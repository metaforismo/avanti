import type {
  CaseDossier,
  ChecklistItem,
  DocumentSummary,
  DsuPrefillField,
  DsuRow,
  DsuSection,
} from "@avanti/contracts";

/**
 * The DSU sheet as work to do: what each field asks of the operator who is typing it into the
 * CAF's software, which file it comes from, and what goes on the clipboard.
 *
 * - `ready`: a value to paste.
 * - `read`: the verified document has it, nobody has read it for the operator.
 * - `ai`: read by the AI, not confirmed: never copied before a person confirms it.
 * - `doubt`: something disagrees, or the file has not been verified yet.
 * - `missing`, `caf`: nothing to paste; `none`: the citizen excluded it, the field stays empty.
 */
export type FieldState = "ready" | "read" | "ai" | "doubt" | "missing" | "caf" | "none";

export type FieldDocument = {
  id: string;
  page: number | null;
  /** The value comes from this file, or the file is only where to check it. */
  role: "source" | "check";
};

export type WorkField = {
  id: string;
  sectionId: string;
  label: string;
  /** As the sheet shows it. */
  value: string | null;
  /** As the management software takes it; null when there is nothing to paste. */
  copy: string | null;
  state: FieldState;
  source: DsuRow["source"]["kind"];
  note: string | null;
  proposal: DsuPrefillField | null;
  document: FieldDocument | null;
  /** Typed here, once per person: in quadro A (FC1 repeats the same values). */
  edit: "taxCode" | "lastName" | null;
};

export type WorkSection = {
  id: string;
  quadro: DsuSection["quadro"];
  title: string;
  memberId: string | null;
  memberName: string | null;
  /** The bank, the property or the vehicle, when one person has several. */
  instance: string | null;
  note: string | null;
  /** What Avanti knows that is not a field of the form («Intestatario», «Istituto»). */
  context: { label: string; value: string }[];
  fields: WorkField[];
};

const SUPPORT = / \(supporto Avanti\)$/;
const INSTANCE = /^(Istituto|Descrizione immobile|Descrizione mezzo) \(supporto Avanti\)$/;
/** Answers that carry the person's own words: a surname may well be «Nessuno». */
const PERSONAL_ANSWERS = new Set(["members", "contact"]);

const slug = (value: string) =>
  value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");

/**
 * What the CAF's software takes in a field (docs/research/dsu-prospetto.md, «Contratto»): dates
 * as gg/mm/aaaa, amounts with a decimal comma, two decimals, no thousands separator and no
 * currency sign; the birth place by name, without the province the model does not ask for. One
 * line only: a line break pasted into a form can submit it.
 */
export function clipboardValue(label: string, value: string): string {
  const text = value.replace(/[\s\p{Cc}\p{Cf}]+/gu, " ").trim();
  if (label === "Codice fiscale") return text.replaceAll(" ", "").toUpperCase();
  if (label === "Comune o Stato estero di nascita") return text.replace(/ \([A-Z]{2}\)$/, "");
  if (label.startsWith("Telefono")) return text.replace(/[\s./()-]/g, "");
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
  const date = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text);
  if (date) return `${date[1]!.padStart(2, "0")}/${date[2]!.padStart(2, "0")}/${date[3]}`;
  return CODE.test(label) ? text : (amountValue(text) ?? text);
}

/** Codes and numbers that only look like an amount: an account «100.123» is not 100123,00. */
const CODE = /^(?:Identificativo|Codice|Numero|Serie|CAP|Targa|Estremi)\b/;

/** «€ 1.234,5» → «1234,50»; null for anything that is not plainly an amount. */
function amountValue(text: string): string | null {
  const bare = text.replace(/^(?:€|EUR)\s*|\s*(?:€|EUR)$/gi, "");
  const signed = bare !== text;
  const grouped = /^(\d{1,3}(?:\.\d{3})+)(?:,(\d{1,2}))?$/.exec(bare);
  const plain = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(bare);
  const [, whole, cents] = grouped ?? plain ?? [];
  // A bare whole number may be a house number or a code: only a sign, a separator or decimals
  // say «amount».
  if (whole === undefined || (!signed && !grouped && cents === undefined)) return null;
  return `${whole.replaceAll(".", "")},${(cents ?? "").padEnd(2, "0")}`;
}

export function workSections(
  dossier: Pick<CaseDossier, "dsuSheet" | "documents" | "checklist">,
  proposals: readonly DsuPrefillField[] = [],
): WorkSection[] {
  const seen = new Map<string, number>();
  const unique = (id: string) => {
    const times = seen.get(id) ?? 0;
    seen.set(id, times + 1);
    return times ? `${id}~${times}` : id;
  };
  return (dossier.dsuSheet?.sections ?? []).map((section) => {
    const contractId = `${section.quadro}:${section.memberId ?? "household"}:${section.instanceId ?? "main"}`;
    const id = unique(contractId);
    const context: WorkSection["context"] = [];
    const fields: WorkField[] = [];
    let instance: string | null = null;
    for (const row of section.rows) {
      const proposal =
        row.value === null
          ? (proposals.find((p) => p.sectionId === contractId && p.label === row.label) ?? null)
          : null;
      if (row.value !== null && INSTANCE.test(row.label)) instance = row.value;
      const state = fieldState(row, proposal);
      if (row.value !== null && SUPPORT.test(row.label) && state === "ready") {
        context.push({ label: row.label.replace(SUPPORT, ""), value: row.value });
        continue;
      }
      fields.push({
        id: unique(`${id}:${slug(row.label)}`),
        sectionId: id,
        label: row.label.replace(SUPPORT, ""),
        value: row.value,
        copy: copyOf(row, state),
        state,
        source: row.source.kind,
        note: row.note ?? null,
        proposal,
        document: fieldDocument(row, section, dossier, proposal),
        edit: editable(row, section),
      });
    }
    return {
      id,
      quadro: section.quadro,
      title: section.title,
      memberId: section.memberId,
      memberName: section.memberName,
      instance,
      note: section.note ?? null,
      context,
      fields,
    };
  });
}

function fieldState(row: DsuRow, proposal: DsuPrefillField | null): FieldState {
  if (proposal) return "ai";
  const { source, value } = row;
  if (value !== null) {
    if (source.kind === "answer" && !PERSONAL_ANSWERS.has(source.questionId)) {
      if (value === "Nessuno") return "none";
      // The citizen said the household is not the simple case: the CAF decides who is in it.
      if (source.questionId === "household_exceptions" && value === "Sì") return "doubt";
      return "ready";
    }
    // A note on the fiscal code, on what was read from it, or on a contact left by whoever
    // sent the case says that something does not add up.
    const checked =
      source.kind === "tax_code" ||
      source.kind === "operator" ||
      (source.kind === "answer" && source.questionId === "contact");
    return checked && row.note ? "doubt" : "ready";
  }
  if (source.kind === "document") return "read";
  if (source.kind === "caf") return "caf";
  // A file is there, but nobody has verified it.
  return source.kind === "missing" && source.checklistItemId && row.note ? "doubt" : "missing";
}

function copyOf(row: DsuRow, state: FieldState): string | null {
  if (row.value === null || state === "none") return null;
  // A box to tick on the form, and a hint that is not on the form: nothing to paste.
  if (row.label === "Casa di abitazione" || SUPPORT.test(row.label)) return null;
  return clipboardValue(row.label, row.value) || null;
}

function editable(row: DsuRow, section: DsuSection): WorkField["edit"] {
  if (section.quadro !== "A" || !section.memberId) return null;
  if (row.label === "Codice fiscale") return "taxCode";
  // The surname only when the citizen did not give it, or the operator already typed it.
  return row.label === "Cognome" && (row.value === null || row.source.kind === "operator")
    ? "lastName"
    : null;
}

const IDENTITY = new Set([
  "Cognome",
  "Nome",
  "Data di nascita",
  "Comune o Stato estero di nascita",
  "Sesso",
  "Cittadinanza",
]);

/** The file to have beside a field: where the value was read, else where it can be checked. */
function fieldDocument(
  row: DsuRow,
  section: DsuSection,
  { checklist, documents }: Pick<CaseDossier, "documents" | "checklist">,
  proposal: DsuPrefillField | null,
): FieldDocument | null {
  const { source } = row;
  const exists = (id: string) => documents.some((doc) => doc.id === id);
  if (proposal && exists(proposal.documentId))
    return { id: proposal.documentId, page: proposal.page, role: "source" };
  if (source.kind === "document" && exists(source.documentId))
    return { id: source.documentId, page: source.page ?? null, role: "source" };
  const latest = (item: ChecklistItem | undefined): DocumentSummary | undefined =>
    item && documents.filter((d) => item.documentIds.includes(d.id) && !d.rejectedAt).at(-1);
  if (source.kind === "missing" && source.checklistItemId) {
    const doc = latest(checklist.find((item) => item.id === source.checklistItemId));
    if (doc) return { id: doc.id, page: null, role: "source" };
  }
  const own = (requirementId: string) =>
    latest(
      checklist.find(
        (item) => item.requirementId === requirementId && item.memberId === section.memberId,
      ),
    );
  let check: DocumentSummary | undefined;
  if (section.quadro === "A" || section.quadro === "FC1") {
    if (!section.memberId) return null;
    if (row.label === "Codice fiscale") check = own("tax_code") ?? own("identity");
    else if (IDENTITY.has(row.label)) check = own("identity");
  } else if (section.quadro === "B") {
    if (row.label === "Casa di abitazione") check = own("rent");
  } else if (section.instanceId && row.value !== null) {
    check = checklist
      .filter((item) => item.id.includes(`:${section.instanceId}_`))
      .map(latest)
      .find(Boolean);
  }
  return check ? { id: check.id, page: null, role: "check" } : null;
}

/** Fields the walk stops at: there is something to paste, to read or to confirm. */
export const isToDo = (field: WorkField) =>
  field.state === "ready" ||
  field.state === "read" ||
  field.state === "ai" ||
  (field.state === "doubt" && field.value !== null);

/** Fields that cannot be filled as they are: missing, or with something to check first. */
export const needsAttention = (field: WorkField) =>
  field.state === "missing" || field.state === "doubt" || field.state === "ai";

/**
 * The next field to work on after `from`, in the model's order, starting over from the top once
 * the end is reached. `skipped`: the missing fields passed over on the way, to say so.
 */
export function nextToDo(
  fields: readonly WorkField[],
  from: string | null,
  done: ReadonlySet<string>,
): { field: WorkField | null; skipped: number } {
  const start = fields.findIndex((field) => field.id === from);
  let skipped = 0;
  for (let step = 1; step <= fields.length; step++) {
    const index = start + step;
    const field = fields[index % fields.length]!;
    if (field.id === from) break;
    if (isToDo(field) && !done.has(field.id))
      return { field, skipped: index < fields.length ? skipped : 0 };
    if (field.state === "missing" && index < fields.length) skipped += 1;
  }
  return { field: null, skipped: 0 };
}

export type Tally = {
  toDo: number;
  done: number;
  read: number;
  missing: number;
  doubt: number;
  caf: number;
};

export function tally(fields: readonly WorkField[], done: ReadonlySet<string> = new Set()): Tally {
  const count = (test: (field: WorkField) => boolean) => fields.filter(test).length;
  return {
    toDo: count(isToDo),
    done: count((field) => isToDo(field) && done.has(field.id)),
    read: count((field) => field.state === "read"),
    missing: count((field) => field.state === "missing"),
    doubt: count((field) => field.state === "doubt" || field.state === "ai"),
    caf: count((field) => field.state === "caf"),
  };
}

export type QuadroSummary = Tally & { quadro: DsuSection["quadro"]; title: string };

/** One line per quadro, every person together: the dossier's summary of the sheet. */
export function quadroSummaries(
  sections: readonly WorkSection[],
  done: ReadonlySet<string> = new Set(),
): QuadroSummary[] {
  const quadri = [...new Set(sections.map((section) => section.quadro))].sort(
    (a, b) => ORDER.indexOf(a) - ORDER.indexOf(b),
  );
  return quadri.map((quadro) => {
    const mine = sections.filter((section) => section.quadro === quadro);
    return {
      quadro,
      title: mine[0]!.title,
      ...tally(
        mine.flatMap((section) => section.fields),
        done,
      ),
    };
  });
}
const ORDER: DsuSection["quadro"][] = [
  "A",
  "B",
  "FC1",
  "FC2",
  "FC3",
  "FC4",
  "FC5",
  "FC6",
  "FC7",
  "FC8",
];

/** Fields whose value is not the one that was there: a copy of it in the software is out of date. */
export function changedValues(before: readonly WorkField[], after: readonly WorkField[]): string[] {
  const now = new Map(after.map((field) => [field.id, field.value]));
  return before
    .filter(
      (field) => field.value !== null && now.has(field.id) && now.get(field.id) !== field.value,
    )
    .map((field) => field.id);
}

/** Events that can change a value already copied into the software. */
const VALUE_EVENTS = new Set([
  "answer.updated",
  "answer.edited",
  "answer.corrected",
  "household.member_updated",
  "renewal.household_confirmed",
]);

/** Whether the answers changed after the version `seen`, the one the last copy was made from. */
export function changedSince(
  timeline: Pick<CaseDossier["timeline"][number], "type" | "at">[],
  seen: string | null,
): boolean {
  if (!seen) return false;
  const limit = Date.parse(seen);
  return timeline.some((event) => VALUE_EVENTS.has(event.type) && Date.parse(event.at) > limit);
}
