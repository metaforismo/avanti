"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  CitizenCase,
  DocumentSummary,
  ErrorCode,
  IntakeTurn,
  IntakeTurnResponse,
  PracticeId,
  Language,
  SubmitCaseRequest,
} from "@avanti/contracts";
import { apiFetch, ApiRequestError } from "@/lib/api";
import {
  createRetryKeys,
  IDEMPOTENCY_HEADER,
  newIdempotencyKey,
  withRetryKey,
} from "@/lib/idempotency";
import { casePath } from "./case-path";
import { loadCatalog } from "./catalog-loader";
import { createLimiter } from "./limiter";
import { prepareUpload } from "./prepare-upload";
import { clearUnsent, noteUnsent } from "./unsent-files";

export type LoadState =
  | { kind: "loading" }
  | { kind: "error"; code: ErrorCode | "network" }
  | { kind: "ready"; data: CitizenCase };

/** The case as the server page read it (lib/citizen/load-case); null: the browser reads it. */
export type InitialCase =
  | { kind: "ready"; data: CitizenCase }
  | { kind: "error"; code: "not_found" | "link_expired" }
  | null;

/**
 * Server messages are only shown for validation errors, which the API localizes. `fields` names
 * the inputs the server refused: the form marks them in its own words. «gone»: what the action
 * was about no longer exists (deleted in another tab), while the case and the link are fine.
 */
export type ActionError = {
  code: ErrorCode | "network" | "gone";
  serverMessage: string | null;
  fields: Record<string, string> | null;
};

export type PendingUpload = {
  id: string;
  fileName: string;
  checklistItemId: string | null;
  progress: number;
  error: ErrorCode | "network" | "compress" | null;
  /** The server's own words for this file (a PDF with too many pages), in the case language. */
  message: string | null;
  /** The photo as the citizen took it, to show it while it goes up; null for PDFs and HEIC. */
  previewUrl: string | null;
};

/** A file whose exact bytes were already on the case: nothing was added (QA-08). */
export type DuplicateUpload = { id: string; fileName: string; checklistItemId: string | null };

function errorCode(error: unknown): ErrorCode | "network" {
  if (error instanceof ApiRequestError) return error.status === 0 ? "network" : error.code;
  return "internal";
}

// A waiting-room Wi-Fi can stay connected while nothing goes through: the browser then waits
// for minutes. No progress for this long means the upload is lost and can be retried.
export const UPLOAD_STALL_MS = 45_000;
// After the last byte the server checks the file (and may analyse it), so it gets longer.
export const UPLOAD_RESPONSE_MS = 120_000;

/** Upload with progress events, which fetch() still cannot report for request bodies. */
function uploadWithProgress(
  url: string,
  body: FormData,
  key: string,
  onProgress: (fraction: number) => void,
): Promise<{ data: CitizenCase; status: number }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let watchdog = 0;
    const wait = (ms: number) => {
      window.clearTimeout(watchdog);
      watchdog = window.setTimeout(() => xhr.abort(), ms);
    };
    const lost = () => {
      window.clearTimeout(watchdog);
      reject(new ApiRequestError(0, "internal", "network"));
    };
    xhr.open("POST", url);
    xhr.responseType = "json";
    xhr.setRequestHeader("Accept", "application/json");
    xhr.setRequestHeader(IDEMPOTENCY_HEADER, key);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
      wait(UPLOAD_STALL_MS);
    };
    xhr.upload.onload = () => wait(UPLOAD_RESPONSE_MS);
    xhr.onerror = lost;
    xhr.onabort = lost;
    xhr.ontimeout = lost;
    xhr.onload = () => {
      window.clearTimeout(watchdog);
      if (xhr.status >= 200 && xhr.status < 300)
        return resolve({ data: xhr.response as CitizenCase, status: xhr.status });
      const payload = xhr.response as {
        error?: { code?: ErrorCode; message?: string; fields?: Record<string, string> };
      } | null;
      reject(
        new ApiRequestError(
          xhr.status,
          payload?.error?.code ?? (xhr.status === 413 ? "file_too_large" : "internal"),
          payload?.error?.message ?? "",
          payload?.error?.fields,
        ),
      );
    };
    wait(UPLOAD_STALL_MS);
    xhr.send(body);
  });
}

const ANALYSIS_POLL_MS = 2500;
const FIRST_LOAD_RETRY_MS = 1500;
// Switching apps back and forth must not refetch the case every time.
const VISIBLE_REFRESH_MS = 15_000;
const PARALLEL_UPLOADS = 2;

async function readCase(path: string, retries: number): Promise<CitizenCase> {
  try {
    return await apiFetch<CitizenCase>(path);
  } catch (error) {
    if (retries === 0 || errorCode(error) !== "network") throw error;
    await new Promise((resolve) => window.setTimeout(resolve, FIRST_LOAD_RETRY_MS));
    return readCase(path, retries - 1);
  }
}

export function useCitizenCase(token: string, initial: InitialCase = null) {
  const [state, setState] = useState<LoadState>(initial ?? { kind: "loading" });
  const [pending, setPending] = useState<string | null>(null);
  const [actionError, setActionError] = useState<ActionError | null>(null);
  // Kept apart from actionError: the language menu is in the header, on every step, and the
  // «Fatto» page shows no action errors. A failed switch must never pass in silence.
  const [languageError, setLanguageError] = useState<ActionError | null>(null);
  // Files of the last pick that sent nothing new, shown where they were picked (the item, or
  // «all together» for null).
  const [duplicates, setDuplicates] = useState<DuplicateUpload[]>([]);
  const [uploads, setUploads] = useState<PendingUpload[]>([]);
  // Assistant replies only answer free text; after a tapped answer they would be stale.
  const [lastTurn, setLastTurn] = useState<IntakeTurn["type"] | null>(null);
  // The story pointed to a practice Avanti can't prepare yet: the need step offers the list.
  const [unavailablePractice, setUnavailablePractice] = useState<PracticeId | null>(null);
  const base = casePath(token);
  const inFlight = useRef(0);
  const uploadSlots = useRef(createLimiter(PARALLEL_UPLOADS));
  const previews = useRef(new Map<string, string>());
  const forgetPreview = useCallback((id: string) => {
    const url = previews.current.get(id);
    if (url) URL.revokeObjectURL(url);
    previews.current.delete(id);
  }, []);
  useEffect(() => {
    const urls = previews.current;
    return () => {
      for (const url of urls.values()) URL.revokeObjectURL(url);
      urls.clear();
    };
  }, []);
  // The files, so a failed upload can be retried without picking the photo again. Once resized,
  // the file kept is the one sent: resizing again gives different bytes, which the server would
  // refuse under the same key (and a slow phone would redo the work). The key travels with the
  // file: a retry after a lost response must not store the document twice.
  const uploadFiles = useRef(
    new Map<
      string,
      { file: File; checklistItemId: string | null; key: string; prepared: boolean }
    >(),
  );
  const keys = useRef(createRetryKeys());

  const loadedAt = useRef(0);
  // Bumped by every change the citizen makes. A read that left before one answers about the
  // case as it was: applied, it would bring back a document just deleted (QA-03).
  const version = useRef(0);

  const read = useCallback(
    async (retries: number) => {
      const started = version.current;
      try {
        const data = await readCase(base, retries);
        if (version.current !== started) return;
        loadedAt.current = Date.now();
        setState({ kind: "ready", data });
      } catch (error) {
        if (version.current !== started) return;
        setState((current) =>
          // A failed background refresh must not wipe a case the citizen is looking at.
          current.kind === "ready" && errorCode(error) === "network"
            ? current
            : { kind: "error", code: errorCode(error) },
        );
      }
    },
    [base],
  );
  const load = useCallback(() => read(0), [read]);

  // From the error screen: show that something is happening, and the result of this attempt.
  const retryLoad = useCallback(() => {
    setState({ kind: "loading" });
    return load();
  }, [load]);

  const readOnMount = useRef(initial === null);
  useEffect(() => {
    if (!readOnMount.current) {
      // Read with the page: the refresh on return counts from now.
      loadedAt.current = Date.now();
      return;
    }
    // Initial fetch: setState happens after the await, not synchronously in the effect.
    // It leaves with the page's scripts, when a slow connection is busiest: one lost request
    // is tried again before the citizen is asked to.
    void read(1);
  }, [read]);

  /**
   * An action answered 404. The link and a document share that answer: ask for the case. If it
   * is still there only the document was gone (deleted in another tab): show the case as it is
   * and say so. Only a case that is gone too means the link is no longer valid.
   */
  const confirmLink = useCallback(
    async (report: (error: ActionError) => void) => {
      version.current += 1;
      try {
        const data = await readCase(base, 1);
        loadedAt.current = Date.now();
        setState({ kind: "ready", data });
        report({ code: "gone", serverMessage: null, fields: null });
      } catch (error) {
        const code = errorCode(error);
        if (code === "not_found" || code === "link_expired") setState({ kind: "error", code });
        else report({ code, serverMessage: null, fields: null });
      }
    },
    [base],
  );

  // Operators may change the case (requests, verification): refresh when the citizen returns.
  useEffect(() => {
    const onVisible = () => {
      if (
        document.visibilityState === "visible" &&
        inFlight.current === 0 &&
        Date.now() - loadedAt.current > VISIBLE_REFRESH_MS
      )
        void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [load]);

  // Documents are analysed in the background after upload: check back until they're done.
  const analysing =
    state.kind === "ready" && state.data.documents.some((doc) => doc.status === "processing");
  useEffect(() => {
    if (!analysing) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible" && inFlight.current === 0) void load();
    }, ANALYSIS_POLL_MS);
    return () => window.clearInterval(id);
  }, [analysing, load]);

  const run = useCallback(
    async <T>(
      key: string,
      action: () => Promise<T>,
      report: (error: ActionError | null) => void = setActionError,
    ): Promise<T | undefined> => {
      inFlight.current += 1;
      version.current += 1;
      setPending(key);
      report(null);
      try {
        return await action();
      } catch (error) {
        const code = errorCode(error);
        if (code === "link_expired") setState({ kind: "error", code });
        else if (code === "not_found") await confirmLink(report);
        else {
          // The case changed elsewhere (another phone, a sent case, the desk): retrying the same
          // action would fail forever, so show the case as it is now.
          if (code === "conflict") void load();
          const fields =
            code === "bad_request" && error instanceof ApiRequestError && error.fields
              ? error.fields
              : null;
          report({
            code,
            serverMessage:
              code === "bad_request" && error instanceof ApiRequestError ? error.message : null,
            fields,
          });
        }
        return undefined;
      } finally {
        inFlight.current -= 1;
        setPending((current) => (current === key ? null : current));
      }
    },
    [confirmLink, load],
  );

  const apply = useCallback((data: CitizenCase | undefined) => {
    if (data) {
      version.current += 1;
      setState({ kind: "ready", data });
    }
    return data;
  }, []);

  const turn = useCallback(
    (input: IntakeTurn, key: string = input.type) =>
      run(key, () =>
        withRetryKey(keys.current, "turn", input, (headers) =>
          apiFetch<IntakeTurnResponse>(`${base}/turn`, { method: "POST", body: input, headers }),
        ),
      ).then((data) => {
        if (data) {
          setLastTurn(input.type);
          setUnavailablePractice(data.unavailablePractice ?? null);
        }
        return apply(data);
      }),
    [apply, base, run],
  );

  // The page changes language in one go: the case in the new language and the interface strings,
  // downloaded together. A catalog that cannot be downloaded is a lost connection.
  const setLanguage = useCallback(
    (language: Language) =>
      run(
        "language",
        async () => {
          const strings = loadCatalog(language).catch(() => {
            throw new ApiRequestError(0, "internal", "network");
          });
          const [data] = await Promise.all([
            apiFetch<CitizenCase>(`${base}/language`, { method: "PUT", body: { language } }),
            strings,
          ]);
          return data;
        },
        setLanguageError,
      ).then(apply),
    [apply, base, run],
  );

  const reassign = useCallback(
    (documentId: string, checklistItemId: string | null) =>
      run(`reassign:${documentId}`, () =>
        apiFetch<CitizenCase>(`${base}/documents/${documentId}`, {
          method: "PATCH",
          body: { checklistItemId },
        }),
      ).then(apply),
    [apply, base, run],
  );

  const removeDocument = useCallback(
    (documentId: string) =>
      run(`remove:${documentId}`, () =>
        withRetryKey(keys.current, "remove", documentId, (headers) =>
          apiFetch<CitizenCase>(`${base}/documents/${documentId}`, { method: "DELETE", headers }),
        ),
      ).then(apply),
    [apply, base, run],
  );

  // The citizen says a flagged document is right anyway; the operator still checks it.
  const keepDocument = useCallback(
    (documentId: string) =>
      run(`keep:${documentId}`, () =>
        apiFetch<CitizenCase>(`${base}/documents/${documentId}/keep`, { method: "POST" }),
      ).then(apply),
    [apply, base, run],
  );

  const submit = useCallback(
    (input: SubmitCaseRequest) =>
      run("submit", () =>
        withRetryKey(keys.current, "submit", input, (headers) =>
          apiFetch<CitizenCase>(`${base}/submit`, { method: "POST", body: input, headers }),
        ),
      ).then((data) => {
        // A sent case takes no more files: a failed one left in the list must not go out later,
        // after the office reopens the case for something else.
        if (data)
          setUploads((list) => {
            for (const failed of list.filter((u) => u.error)) {
              uploadFiles.current.delete(failed.id);
              forgetPreview(failed.id);
            }
            return list.filter((u) => !u.error);
          });
        return apply(data);
      }),
    [apply, base, run, forgetPreview],
  );

  const upload = useCallback(
    async (
      file: File,
      checklistItemId: string | null,
      key = newIdempotencyKey(),
      prepared = false,
    ) => {
      const id = crypto.randomUUID();
      version.current += 1;
      uploadFiles.current.set(id, { file, checklistItemId, key, prepared });
      // HEIC is not drawn by most browsers: it would show a broken image.
      const previewUrl =
        file.type.startsWith("image/") && file.type !== "image/heic" && file.type !== "image/heif"
          ? URL.createObjectURL(file)
          : null;
      if (previewUrl) previews.current.set(id, previewUrl);
      const patch = (update: Partial<PendingUpload>) =>
        setUploads((list) => list.map((u) => (u.id === id ? { ...u, ...update } : u)));
      setUploads((list) => [
        ...list,
        {
          id,
          fileName: file.name,
          checklistItemId,
          progress: 0,
          error: null,
          message: null,
          previewUrl,
        },
      ]);

      // Several photos at once wait in line: resizing them all together strains older phones,
      // and the server accepts a few uploads per case at a time.
      await uploadSlots.current(async () => {
        const ready = prepared ? { ok: true as const, file } : await prepareUpload(file);
        if (!ready.ok) {
          patch({ error: ready.reason });
          return;
        }
        if (uploadFiles.current.has(id))
          uploadFiles.current.set(id, { file: ready.file, checklistItemId, key, prepared: true });
        const body = new FormData();
        body.append("file", ready.file);
        if (checklistItemId) body.append("checklistItemId", checklistItemId);
        inFlight.current += 1;
        try {
          const { data, status } = await uploadWithProgress(`${base}/documents`, body, key, (p) =>
            patch({ progress: p }),
          );
          setUploads((list) => list.filter((u) => u.id !== id));
          uploadFiles.current.delete(id);
          forgetPreview(id);
          // 200 instead of 201: the same bytes were already on this item, nothing was added.
          if (status === 200)
            setDuplicates((list) => [...list, { id, fileName: file.name, checklistItemId }]);
          apply(data);
        } catch (error) {
          const code = errorCode(error);
          if (code === "link_expired") setState({ kind: "error", code });
          else if (code === "not_found") void confirmLink(setActionError);
          if (code === "conflict") void load();
          patch({
            error: code,
            message: error instanceof ApiRequestError && error.fields?.file ? error.message : null,
          });
        } finally {
          inFlight.current -= 1;
        }
      });
    },
    [apply, base, confirmLink, load, forgetPreview],
  );

  /** The files of one pick, or one photo; what the previous pick had to say is over. */
  const uploadAll = useCallback(
    (files: readonly File[], checklistItemId: string | null) => {
      setDuplicates([]);
      for (const file of files) void upload(file, checklistItemId);
    },
    [upload],
  );

  /**
   * Puts a document on the items the citizen chose. One photo can hold two papers, and one
   * certificate can cover two accounts: the first item takes the document, each other one gets a
   * copy of the same file (stored once per item, so the desk can verify them one by one).
   */
  const placeDocument = useCallback(
    async (document: DocumentSummary, itemIds: readonly string[]) => {
      const [first, ...others] = itemIds;
      if (!first) return false;
      // Already there: only copies are asked for, and moving it onto itself would undo what the
      // desk decided on that item.
      if (document.checklistItemId !== first && !(await reassign(document.id, first))) return false;
      if (!others.length) return true;
      const copied = await run(`reassign:${document.id}`, async () => {
        const response = await fetch(`${base}/documents/${document.id}/file`).catch(() => null);
        if (!response?.ok) throw new ApiRequestError(0, "internal", "network");
        const file = new File([await response.blob()], document.fileName, {
          type: document.mimeType,
        });
        for (const itemId of others) void upload(file, itemId, newIdempotencyKey(), true);
        return true;
      });
      return copied === true;
    },
    [base, reassign, run, upload],
  );

  const dismissUpload = useCallback(
    (id: string) => {
      uploadFiles.current.delete(id);
      forgetPreview(id);
      setUploads((list) => list.filter((u) => u.id !== id));
    },
    [forgetPreview],
  );

  const retryUpload = useCallback(
    (id: string) => {
      const original = uploadFiles.current.get(id);
      dismissUpload(id);
      if (original)
        void upload(original.file, original.checklistItemId, original.key, original.prepared);
    },
    [dismissUpload, upload],
  );

  // Closing the page now would lose these files: the browser asks first where it can, and where
  // it can't (phones) the next visit says how many did not arrive.
  const unsent = uploads.filter((u) => !u.error || u.error === "network").length;
  const caseId = state.kind === "ready" ? state.data.id : null;
  useEffect(() => {
    if (caseId && unsent) noteUnsent(caseId, unsent);
    if (!caseId || !unsent) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => {
      window.removeEventListener("beforeunload", ask);
      clearUnsent(caseId);
    };
  }, [caseId, unsent]);

  return {
    state,
    pending,
    actionError,
    clearActionError: () => setActionError(null),
    languageError,
    clearLanguageError: () => setLanguageError(null),
    duplicates,
    clearDuplicates: () => setDuplicates([]),
    uploads,
    lastTurn,
    unavailablePractice,
    reload: load,
    retryLoad,
    turn,
    setLanguage,
    placeDocument,
    removeDocument,
    keepDocument,
    submit,
    uploadAll,
    retryUpload,
    dismissUpload,
  };
}

export type CitizenCaseApi = ReturnType<typeof useCitizenCase>;
