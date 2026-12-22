import type { CaseDossier, ChecklistItem, DocumentSummary, MemberInput } from "@avanti/contracts";

/**
 * Where a file dropped without a place most likely belongs: the one item of the type Avanti
 * recognised. Two people waiting for the same document is a guess, and stays the operator's.
 */
export function suggestedItem(
  doc: DocumentSummary,
  dossier: Pick<CaseDossier, "checklist">,
): ChecklistItem | null {
  const type = doc.analysis?.detectedRequirementId;
  if (!type || doc.rejectedAt) return null;
  const items = dossier.checklist.filter((item) => item.requirementId === type);
  const waiting = items.filter((item) => item.status === "missing" || item.status === "rejected");
  const candidates = waiting.length ? waiting : items;
  return candidates.length === 1 ? candidates[0]! : null;
}

export type MemberDraft = {
  key: string;
  role: MemberInput["role"] | "";
  firstName: string;
  lastName: string;
  yearText: string;
  /** The person as stored: fields this form does not show go back unchanged. */
  stored?: MemberInput;
};

export const MAX_MEMBERS = 20;

/** Name already typed for the contact, so the applicant is not asked for it twice. */
export type Applicant = { firstName: string | null; lastName: string | null };

export function memberDrafts(
  stored: MemberInput[],
  expected: number | null,
  applicant?: Applicant,
): MemberDraft[] {
  const drafts = stored.map((member, index): MemberDraft => ({
    key: member.id ?? `stored-${index}`,
    role: member.role,
    firstName: member.firstName,
    lastName: member.lastName ?? "",
    yearText: member.birthYear ? String(member.birthYear) : "",
    stored: member,
  }));
  if (!drafts.some((draft) => draft.role === "richiedente"))
    drafts.unshift({
      ...emptyDraft("applicant"),
      role: "richiedente",
      firstName: applicant?.firstName ?? "",
      lastName: applicant?.lastName ?? "",
    });
  while (expected && drafts.length < Math.min(expected, MAX_MEMBERS))
    drafts.push(emptyDraft(`new-${drafts.length}`));
  return drafts;
}

export const emptyDraft = (key: string): MemberDraft => ({
  key,
  role: "",
  firstName: "",
  lastName: "",
  yearText: "",
});

export type MemberProblem = { key: string; field: "role" | "firstName" | "yearText" };

/** The people to send, or the first field still to fill: never a half-typed year dropped. */
export function membersFrom(
  drafts: MemberDraft[],
  currentYear: number,
): { members: MemberInput[]; problem: null } | { members: null; problem: MemberProblem } {
  const members: MemberInput[] = [];
  for (const draft of drafts) {
    if (!draft.role) return { members: null, problem: { key: draft.key, field: "role" } };
    if (!draft.firstName.trim())
      return { members: null, problem: { key: draft.key, field: "firstName" } };
    const year = draft.yearText ? Number(draft.yearText) : undefined;
    if (year !== undefined && !(year >= 1900 && year <= currentYear))
      return { members: null, problem: { key: draft.key, field: "yearText" } };
    const { birthDate, ...stored } = draft.stored ?? {};
    members.push({
      ...stored,
      // A date of birth from another year contradicts the corrected one.
      ...(birthDate && (year === undefined || Number(birthDate.slice(0, 4)) === year)
        ? { birthDate }
        : {}),
      role: draft.role,
      firstName: draft.firstName.trim(),
      lastName: draft.lastName.trim() || undefined,
      birthYear: year,
    });
  }
  return { members, problem: null };
}
