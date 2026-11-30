import { cache } from "react";
import { app } from "@avanti/api";
import type { CitizenCase } from "@avanti/contracts";
import { casePath } from "./case-path";
import type { InitialCase } from "./use-citizen-case";

/**
 * The case read in-process with the page, so the first step is in the HTML instead of after
 * all of the scripts (docs/perf/audit-2026-12.md, P1). The same GET the browser would make:
 * no extra rights, and the API logs no path or token. Cached per request only (React `cache`),
 * shared by the page and its metadata; the page itself is dynamic and `no-store`.
 * Any failure falls back to the browser's fetch.
 */
export const loadCase = cache(async (token: string): Promise<InitialCase> => {
  try {
    const response = await app.request(casePath(token));
    if (response.status === 404) return { kind: "error", code: "not_found" };
    if (response.status === 410) return { kind: "error", code: "link_expired" };
    return response.ok ? { kind: "ready", data: (await response.json()) as CitizenCase } : null;
  } catch {
    return null;
  }
});
