import { and, eq, gt } from "drizzle-orm";
import { checklistReviews, documents, storageDeletions, type Database } from "@avanti/db";
import {
  UPLOAD_LIMITS,
  UploadDocumentFields,
  type ChecklistItem,
  type Language,
} from "@avanti/contracts";
import { heuristicAnalysis } from "./ai";
import { parse, type ApiContext, type Services } from "./context";
import { refreshConsistency } from "./copilot";
import { analyzePendingDocument } from "./document-analysis";
import { citizenView, type CaseRow } from "./dossier";
import { idempotent, remember, replayOf } from "./idempotency";
import { assertImageSafe } from "./image-safety";
import { safeError } from "./logging";
import { pdfPages, PdfTooManyPages } from "./pdf-pages";
import { ApiFailure, hashBytes, sanitizeName, sniffMime } from "./security";

/**
 * Who is adding the file. The citizen's link and the desk share limits, checks, storage and
 * analysis; they differ in who may write, what counts as a copy and what the case remembers.
 */
export type Uploader = {
  /** Owner of the idempotency key: `citizen` or the operator's id. */
  actor: string;
  /** The operator's id when the desk adds the file. */
  operatorId: string | null;
  /** Language of the messages that are not already Italian for everyone. */
  language: Language;
  /** Authorises again and reads the current row; with `lock`, under the case lock. */
  current: (db: Database, lock: boolean) => Promise<CaseRow>;
  assertOpen: (row: CaseRow) => void;
  /** Files the uploader can see: a hidden one must not be revealed by «already there». */
  sees: (document: typeof documents.$inferSelect, row: CaseRow) => boolean;
  /** Advances the case and records the upload, in the transaction that stores the document. */
  stored: (
    tx: Database,
    row: CaseRow,
    details: { bytes: number; heuristic: boolean },
  ) => Promise<CaseRow>;
};

/** `created: false` when these bytes were already there: nothing new was stored. */
export type UploadOutcome = { row: CaseRow; created: boolean };

export async function uploadDocument(
  c: ApiContext,
  s: Services,
  initial: CaseRow,
  uploader: Uploader,
): Promise<UploadOutcome> {
  const scope = { caseId: initial.id, actor: uploader.actor, route: "documents.upload" };
  const keyed = (upload: Awaited<ReturnType<typeof readUpload>> | null) =>
    idempotent(
      s,
      c,
      scope,
      upload && {
        checklistItemId: upload.fields.checklistItemId ?? null,
        sha256: hashBytes(upload.bytes),
      },
    );
  // A stored upload with this key: compare the file before answering, but without reserving
  // storage, so the retry also works after the case was sent and never reaches storage again.
  if (await replayOf(s.db, keyed(null), s.clock(), { matchInput: false })) {
    if (!(await replayOf(s.db, keyed(await readUpload(c)), s.clock())))
      throw new ApiFailure("conflict", 409, "Il caricamento è cambiato. Riprova il file.");
    return { row: await uploader.current(s.db, false), created: true };
  }
  uploader.assertOpen(initial);
  const id = crypto.randomUUID();
  const leaseId = `upload:${id}`;
  const requestedKey = `${initial.organizationId}/${initial.id}/${id}`;
  let key = requestedKey;
  let writeStarted = false;
  let putSucceeded = false;
  let committed = false;
  // Reserve before consuming the body. Submit and other instances share the case lock.
  await s.db.transaction(async (tx) => {
    uploader.assertOpen(await uploader.current(tx, true));
    await tx.insert(storageDeletions).values({
      id: leaseId,
      caseId: initial.id,
      storageKey: requestedKey,
      createdAt: s.clock().toISOString(),
      nextAttemptAt: new Date(s.clock().getTime() + 600000).toISOString(),
    });
  });
  try {
    const upload = await readUpload(c);
    const { file, fields, bytes } = upload;
    const action = keyed(upload);
    // A concurrent attempt stored it while this one read the body: no AI, no second copy.
    if (await replayOf(s.db, action, s.clock()))
      throw new ReplayedUpload(await uploader.current(s.db, false));
    const mime = sniffMime(bytes);
    if (!mime || !UPLOAD_LIMITS.mimeTypes.some((t) => t === mime))
      throw new ApiFailure("unsupported_file", 415, "Carica un PDF o un'immagine supportata.");
    if (file.type && file.type !== "application/octet-stream" && file.type !== mime)
      throw new ApiFailure("unsupported_file", 415, "Il tipo dichiarato non corrisponde al file.");
    assertImageSafe(bytes, mime);
    const pages = await pdfPages(bytes, mime).catch((error: unknown) => {
      throw error instanceof PdfTooManyPages ? new PdfTooManyPages(uploader.language) : error;
    });
    const view = await citizenView(s.db, initial, s.clock(), "it", true);
    assertDocumentLimit(view.documents.length);
    assertCaseBytes(view.documents, file.size);
    if (fields.checklistItemId && !view.checklist.some((i) => i.id === fields.checklistItemId))
      throw new ApiFailure("bad_request", 400, "Voce della checklist non valida.");
    // A double tap in the gallery, or a retry under a new key: no second copy, no AI call.
    if (await sameFileStored(s.db, initial, bytes, fields.checklistItemId ?? null, uploader.sees)) {
      const current = await uploader.current(s.db, false);
      // Stored meanwhile by an attempt with this same key: that is a retry, not a duplicate.
      if (await replayOf(s.db, action, s.clock())) throw new ReplayedUpload(current);
      throw new DuplicateUpload(current);
    }
    const fileName = sanitizeName(file.name, mime);
    const requirements = [...new Set(view.checklist.map((i) => i.requirementId))];
    const analysis = s.background
      ? heuristicAnalysis(fileName, requirements)
      : await s.ai.analyze(bytes, mime, fileName, requirements);
    writeStarted = true;
    key = await s.storage.put(requestedKey, bytes, mime);
    putSucceeded = true;
    const row = await s.db.transaction(async (tx) => {
      const current = await uploader.current(tx, true);
      if (await replayOf(tx, action, s.clock())) throw new ReplayedUpload(current);
      uploader.assertOpen(current);
      // The same file sent twice at once: both passed the first check before either stored it.
      if (await sameFileStored(tx, current, bytes, fields.checklistItemId ?? null, uploader.sees))
        throw new DuplicateUpload(current);
      // Locked until commit: the cleanup claims the same row with SKIP LOCKED, so it can
      // neither delete this file mid-commit nor be overtaken by a commit after deleting it.
      const [lease] = await tx
        .select()
        .from(storageDeletions)
        .where(
          and(
            eq(storageDeletions.id, leaseId),
            gt(storageDeletions.nextAttemptAt, s.clock().toISOString()),
          ),
        )
        .for("update");
      if (!lease)
        throw new ApiFailure("conflict", 409, "Il caricamento è scaduto. Riprova il file.");
      const fresh = await citizenView(tx, current, s.clock(), "it", true);
      assertDocumentLimit(fresh.documents.length);
      assertCaseBytes(fresh.documents, file.size);
      const item = uploadChecklistItem(
        fresh.checklist,
        fields.checklistItemId,
        analysis.detectedRequirementId,
      );
      if (item)
        await tx
          .delete(checklistReviews)
          .where(
            and(eq(checklistReviews.caseId, current.id), eq(checklistReviews.itemId, item.id)),
          );
      await tx.insert(documents).values({
        id,
        caseId: current.id,
        fileName,
        mimeType: mime,
        sizeBytes: bytes.length,
        pages,
        storageKey: key,
        sha256: hashBytes(bytes),
        uploadedAt: s.clock().toISOString(),
        checklistItemId: item?.id ?? null,
        memberId: item?.memberId ?? null,
        status: s.background ? "processing" : "analyzed",
        analysis: s.background ? null : analysis,
        uploadedByOperatorId: uploader.operatorId,
      });
      await tx.delete(storageDeletions).where(eq(storageDeletions.id, leaseId));
      const updated = await uploader.stored(tx, current, {
        bytes: bytes.length,
        heuristic: analysis.engine === "heuristic",
      });
      await remember(tx, action, s.clock());
      return updated;
    });
    committed = true;
    if (s.background) {
      try {
        s.background(async () => {
          try {
            await analyzePendingDocument(s, id);
          } catch {
            /* The maintenance job retries persisted processing documents. */
          }
        });
      } catch {
        /* Scheduling is optional; the durable job already exists. */
      }
    } else await refreshConsistency(s, row);
    return { row, created: true };
  } catch (error) {
    if (committed) throw error;
    if (!writeStarted) await s.db.delete(storageDeletions).where(eq(storageDeletions.id, leaseId));
    // A failed put can have an ambiguous remote result; retain its original cleanup deadline.
    else if (putSucceeded) await rollbackStored(c, s, initial, id, key);
    // A concurrent attempt with the same key stored the document: this copy was removed above.
    if (error instanceof ReplayedUpload) return { row: error.row, created: true };
    if (error instanceof DuplicateUpload) return { row: error.row, created: false };
    throw error;
  }
}

/** The file reached storage but no document refers to it: delete it, or leave it to the cleanup. */
async function rollbackStored(c: ApiContext, s: Services, row: CaseRow, id: string, key: string) {
  const leaseId = `upload:${id}`;
  try {
    await s.storage.delete(key);
    await s.db.delete(storageDeletions).where(eq(storageDeletions.id, leaseId));
  } catch (cleanupError) {
    await s.db
      .insert(storageDeletions)
      .values({
        id: leaseId,
        caseId: row.id,
        storageKey: key,
        createdAt: s.clock().toISOString(),
        nextAttemptAt: s.clock().toISOString(),
      })
      .onConflictDoUpdate({
        target: storageDeletions.id,
        set: { storageKey: key, nextAttemptAt: s.clock().toISOString() },
      })
      .catch((insertError) => {
        (s.errorLogger ?? console.error)({
          requestId: c.get("requestId"),
          ...safeError(insertError),
        });
      });
    (s.storageLogger ?? console.error)({
      op: "upload.rollback",
      caseId: row.id,
      documentId: id,
      errorName: safeError(cleanupError).name,
    });
  }
}

async function readUpload(c: ApiContext) {
  let form: FormData;
  try {
    form = await c.req.formData();
  } catch {
    throw new ApiFailure("bad_request", 400, "Caricamento non valido.");
  }
  const file = form.get("file");
  if (!(file instanceof File))
    throw new ApiFailure("bad_request", 400, "Scegli un file da caricare.");
  if (!file.size) throw new ApiFailure("unsupported_file", 415, "Il file è vuoto.");
  if (form.getAll("file").length !== 1)
    throw new ApiFailure("bad_request", 400, "Carica un solo file alla volta.");
  if (file.size > UPLOAD_LIMITS.maxBytes)
    throw new ApiFailure("file_too_large", 413, "Il file è troppo grande. Il limite è 4 MB.");
  const fields = parse(UploadDocumentFields, {
    checklistItemId: form.get("checklistItemId") ?? undefined,
  });
  return { file, fields, bytes: new Uint8Array(await file.arrayBuffer()) };
}

function uploadChecklistItem(
  checklist: ChecklistItem[],
  requestedId: string | undefined,
  detectedRequirementId: string | null,
) {
  if (requestedId) {
    const item = checklist.find((entry) => entry.id === requestedId);
    if (!item) {
      throw new ApiFailure("conflict", 409, "La checklist è cambiata. Riprova il caricamento.");
    }
    return item;
  }
  const candidates = checklist.filter((item) => item.requirementId === detectedRequirementId);
  return candidates.length === 1 ? candidates[0] : undefined;
}

class ReplayedUpload extends Error {
  constructor(readonly row: CaseRow) {
    super("ReplayedUpload");
  }
}
class DuplicateUpload extends Error {
  constructor(readonly row: CaseRow) {
    super("DuplicateUpload");
  }
}

/**
 * These exact bytes are already there for this item (or, with no item chosen, for any): a second
 * copy would only double the operator's work. The same file on another item stays allowed (one
 * PDF can hold two documents) and is flagged as a duplicate in the dossier.
 */
async function sameFileStored(
  db: Database,
  row: CaseRow,
  bytes: Uint8Array,
  checklistItemId: string | null,
  sees: Uploader["sees"],
) {
  const stored = await db
    .select()
    .from(documents)
    .where(and(eq(documents.caseId, row.id), eq(documents.sha256, hashBytes(bytes))));
  return stored.some(
    (document) =>
      sees(document, row) &&
      (checklistItemId === null || document.checklistItemId === checklistItemId),
  );
}

export const MAX_CASE_BYTES = 120 * 1024 * 1024;
export const MAX_CASE_DOCUMENTS = 60;
function assertCaseBytes(stored: { sizeBytes: number }[], incoming: number) {
  if (stored.reduce((total, document) => total + document.sizeBytes, incoming) > MAX_CASE_BYTES)
    throw new ApiFailure(
      "case_full",
      409,
      "Hai raggiunto il limite di 120 MB per fascicolo. Elimina i documenti non necessari.",
    );
}
function assertDocumentLimit(count: number) {
  if (count >= MAX_CASE_DOCUMENTS)
    throw new ApiFailure(
      "case_full",
      409,
      "Hai raggiunto il limite di 60 documenti. Elimina quelli non necessari.",
    );
}
