"use client";

import { useCallback, useRef, useState } from "react";
import type { CaseDossier, UpdateMemberRequest } from "@avanti/contracts";
import { apiFetch, ApiRequestError } from "@/lib/api";

const CHANGED =
  "La pratica è cambiata nel frattempo. Ti mostriamo la versione aggiornata: controlla e ripeti.";

/**
 * The two things the workbench writes to the case: a fiscal code or a surname typed by the
 * operator, and the decision on a value the AI read. Every write carries the version shown; a
 * conflict reads the case again and lets the operator decide, never retries on its own.
 */
export function useWorkbenchWrites(caseId: string, setData: (dossier: CaseDossier) => void) {
  const base = `/api/cases/${encodeURIComponent(caseId)}`;
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  const perform = useCallback(
    async (key: string, dossier: CaseDossier, run: (seen: string) => Promise<unknown>) => {
      if (busy.current) return null;
      busy.current = true;
      setPending(key);
      setError(null);
      const show = (next: CaseDossier) => {
        setData(next);
        return next;
      };
      try {
        let seen = dossier.updatedAt;
        // The review starts with the first real action, as on the dossier.
        if (dossier.status === "submitted") {
          const started = await apiFetch<CaseDossier>(base, {
            method: "PATCH",
            body: { status: "in_review", expectedUpdatedAt: seen },
          });
          seen = started.updatedAt;
        }
        const result = await run(seen);
        return result && typeof result === "object" && "checklist" in result
          ? show(result as CaseDossier)
          : show(await apiFetch<CaseDossier>(base));
      } catch (err) {
        if (!(err instanceof ApiRequestError)) {
          setError("Operazione non riuscita. Riprova.");
          return null;
        }
        if (err.code === "conflict") {
          const next = await apiFetch<CaseDossier>(base).catch(() => null);
          if (next) show(next);
          // A rule, not a colleague's change, when the case is still the one that was shown.
          setError(next && next.updatedAt !== dossier.updatedAt ? CHANGED : err.message);
          return null;
        }
        // A session that ended has its own notice from the console shell.
        if (err.status !== 401) setError(err.message);
        return null;
      } finally {
        busy.current = false;
        setPending(null);
      }
    },
    [base, setData],
  );

  return {
    pending,
    error,
    clearError: useCallback(() => setError(null), []),
    updateMember: useCallback(
      (
        dossier: CaseDossier,
        memberId: string,
        input: Omit<UpdateMemberRequest, "expectedUpdatedAt">,
      ) =>
        perform(`member:${memberId}`, dossier, (expectedUpdatedAt) =>
          apiFetch(`${base}/members/${encodeURIComponent(memberId)}`, {
            method: "PATCH",
            body: { ...input, expectedUpdatedAt },
          }),
        ),
      [base, perform],
    ),
    decide: useCallback(
      (dossier: CaseDossier, fieldId: string, decision: "accept" | "reject") =>
        perform(`prefill:${decision}`, dossier, () =>
          apiFetch(`${base}/ai/dsu-prefill/${encodeURIComponent(fieldId)}/${decision}`, {
            method: "POST",
          }),
        ),
      [base, perform],
    ),
  };
}
