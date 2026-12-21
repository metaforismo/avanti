/**
 * How many files were still going up when the page went away. Only a number is kept, never a
 * name or a file: on the next visit the citizen reads that they must be chosen again. Storage may
 * be unavailable (private mode): then nothing is said.
 */
const key = (caseId: string) => `avanti:unsent:${caseId}`;

export function noteUnsent(caseId: string, count: number) {
  try {
    localStorage.setItem(key(caseId), String(count));
  } catch {}
}

export function clearUnsent(caseId: string) {
  try {
    localStorage.removeItem(key(caseId));
  } catch {}
}

const previous = new Map<string, number>();

/** Files the previous visit lost. Read once per page, so this visit's own uploads don't count. */
export function lostFiles(caseId: string): number {
  const known = previous.get(caseId);
  if (known !== undefined) return known;
  let count = 0;
  try {
    count = Number(localStorage.getItem(key(caseId)));
  } catch {}
  clearUnsent(caseId);
  const lost = Number.isInteger(count) && count > 0 && count <= 60 ? count : 0;
  previous.set(caseId, lost);
  return lost;
}

export function forgetLost(caseId: string) {
  previous.set(caseId, 0);
}
