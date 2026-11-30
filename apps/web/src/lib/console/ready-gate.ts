import type { CaseDossier } from "@avanti/contracts";

export type ReadyGate = {
  ok: boolean;
  /** Required documents nobody uploaded. */
  missing: number;
  /** Required documents uploaded but not yet verified (or rejected and waiting for another). */
  toCheck: number;
  /** Blocking problems other than a missing document. */
  blockers: number;
  /** The practice is not identified yet. */
  unclassified: boolean;
};

/**
 * Whether «Segna come pronta» can succeed, by the server's own rule (PATCH /cases/:id in
 * packages/api/src/operator.ts): a practice, no blocking finding, and every required item
 * verified or marked not needed. The server also refuses while the citizen's interview has a
 * question left; the dossier does not carry it, so that refusal is reported with the server's
 * message. Uploaded is not enough: the operator vouches for each document.
 */
export function readyGate(dossier: Pick<CaseDossier, "checklist" | "findings" | "practice">) {
  const open = dossier.checklist.filter(
    (item) => item.required && item.status !== "verified" && item.status !== "waived",
  );
  const missing = open.filter((item) => item.status === "missing").length;
  const blockers = dossier.findings.filter(
    (finding) => finding.severity === "blocker" && finding.code !== "checklist.missing",
  ).length;
  const unclassified = !dossier.practice;
  const gate: ReadyGate = {
    ok: false,
    missing,
    toCheck: open.length - missing,
    blockers,
    unclassified,
  };
  gate.ok = open.length === 0 && blockers === 0 && !unclassified;
  return gate;
}

/** «Mancano 2 documenti obbligatori, 3 sono da verificare e c'è 1 problema bloccante.» */
export function readyGateSentence(gate: ReadyGate): string {
  const parts = [
    gate.unclassified && "la pratica non è ancora identificata",
    gate.missing > 0 &&
      (gate.missing === 1
        ? "manca 1 documento obbligatorio"
        : `mancano ${gate.missing} documenti obbligatori`),
    gate.toCheck > 0 &&
      (gate.toCheck === 1
        ? "1 documento obbligatorio è da verificare"
        : `${gate.toCheck} documenti obbligatori sono da verificare`),
    gate.blockers > 0 &&
      (gate.blockers === 1
        ? "c’è 1 problema bloccante"
        : `ci sono ${gate.blockers} problemi bloccanti`),
  ].filter((part): part is string => typeof part === "string");
  if (parts.length === 0) return "";
  const text =
    parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(", ")} e ${parts.at(-1)!}`;
  return `${text[0]!.toUpperCase()}${text.slice(1)}.`;
}
