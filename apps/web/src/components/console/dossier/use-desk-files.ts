import { useCallback, useEffect, useRef, useState } from "react";
import type { CaseDossier } from "@avanti/contracts";
import { apiFetch, ApiRequestError } from "@/lib/api";
import { prepareUpload } from "@/lib/citizen/prepare-upload";
import { IDEMPOTENCY_HEADER, newIdempotencyKey } from "@/lib/idempotency";
import { layerOpen } from "@/lib/open-layer";
import type { DossierActions } from "./dossier-view";

export type DeskFile = {
  id: string;
  name: string;
  itemId: string | null;
  state: "sending" | "failed";
  message?: string;
  /** The same file could go through on a second try (network, limit), unlike a wrong format. */
  retryable?: boolean;
};

const REASONS = {
  unsupported_file: "Formato non accettato: servono PDF, JPG, PNG, WebP o HEIC.",
  file_too_large: "Il file supera i 4 MB: dividilo o scansionalo a risoluzione più bassa.",
  compress: "Foto troppo grande per essere ridotta qui: salvala in JPG e riprova.",
};

/**
 * Files added from the dossier, one after the other behind the page's other writes: a decision
 * taken while a scan is going up carries the version the upload returned, and is not refused.
 */
export function useDeskFiles(dossier: CaseDossier, write: DossierActions["desk"]) {
  const [files, setFiles] = useState<DeskFile[]>([]);
  const [said, setSaid] = useState("");
  // The bytes and the key of each file: a retry after a lost answer sends the same ones.
  const sources = useRef(new Map<string, { file: File; key: string; ready: boolean }>());
  const url = `/api/cases/${encodeURIComponent(dossier.id)}/documents`;

  const dismiss = useCallback((id: string) => {
    sources.current.delete(id);
    setFiles((list) => list.filter((entry) => entry.id !== id));
  }, []);

  const send = useCallback(
    async (entry: DeskFile) => {
      const source = sources.current.get(entry.id);
      if (!source) return;
      const failed = (message: string, retryable = false) => {
        setSaid(`${entry.name}: ${message}`);
        setFiles((list) =>
          list.map((other) =>
            other.id === entry.id ? { ...other, state: "failed", message, retryable } : other,
          ),
        );
      };
      setFiles((list) =>
        list.map((other) => (other.id === entry.id ? { ...entry, state: "sending" } : other)),
      );
      if (!source.ready) {
        // A dropped folder looks like a file until it is read.
        const prepared = await prepareUpload(source.file).catch(() => null);
        if (!prepared?.ok) return failed(REASONS[prepared?.reason ?? "unsupported_file"]);
        source.file = prepared.file;
        source.ready = true;
      }
      await write(async (seen) => {
        const form = new FormData();
        form.set("file", source.file);
        if (entry.itemId) form.set("checklistItemId", entry.itemId);
        try {
          const next = await apiFetch<CaseDossier>(url, {
            method: "POST",
            headers: { [IDEMPOTENCY_HEADER]: source.key },
            body: form,
          });
          const known = new Set(seen.documents.map((doc) => doc.id));
          if (next.documents.every((doc) => known.has(doc.id)))
            failed("Questo file è già nel fascicolo.");
          else {
            dismiss(entry.id);
            setSaid(`${entry.name} aggiunto.`);
          }
          return next;
        } catch (error) {
          failed(
            error instanceof ApiRequestError ? error.message : "Caricamento non riuscito. Riprova.",
            true,
          );
          return seen;
        }
      });
    },
    [dismiss, url, write],
  );

  const add = useCallback(
    (list: Iterable<File>, itemId: string | null) => {
      const entries = Array.from(list, (file): DeskFile => {
        const id = newIdempotencyKey();
        sources.current.set(id, { file, key: id, ready: false });
        return { id, name: file.name, itemId, state: "sending" };
      });
      if (!entries.length) return;
      setFiles((before) => [...before, ...entries]);
      setSaid(
        entries.length === 1 ? `Carico ${entries[0]!.name}…` : `Carico ${entries.length} file…`,
      );
      for (const entry of entries) void send(entry);
    },
    [send],
  );

  // Closing the tab with a scan half sent would lose it without a word.
  const sending = files.some((entry) => entry.state === "sending");
  useEffect(() => {
    if (!sending) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [sending]);

  return { files, said, add, retry: send, dismiss };
}

/**
 * Files dragged over the page: `over` is the checklist item under the pointer (its element
 * carries `data-drop-item`), null anywhere else. The whole page accepts them, or a scan dropped
 * a few pixels off would open in the tab in place of the dossier.
 */
export function useFileDrop(
  enabled: boolean,
  onDrop: (files: File[], itemId: string | null) => void,
) {
  const [drag, setDrag] = useState<{ over: string | null } | null>(null);
  const handler = useRef(onDrop);
  useEffect(() => {
    handler.current = onDrop;
  }, [onDrop]);
  useEffect(() => {
    if (!enabled) return;
    const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;
    const itemAt = (event: DragEvent) =>
      (event.target instanceof Element
        ? event.target.closest<HTMLElement>("[data-drop-item]")?.dataset.dropItem
        : null) ?? null;
    const move = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      const blocked = layerOpen();
      event.dataTransfer!.dropEffect = blocked ? "none" : "copy";
      if (blocked) return;
      const over = itemAt(event);
      setDrag((before) => (before && before.over === over ? before : { over }));
    };
    // Null when the pointer leaves the window (or Esc ends the drag), not between two elements.
    const leave = (event: DragEvent) => {
      if (event.relatedTarget === null) setDrag(null);
    };
    const drop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      setDrag(null);
      if (!layerOpen()) handler.current([...(event.dataTransfer?.files ?? [])], itemAt(event));
    };
    window.addEventListener("dragover", move);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", move);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, [enabled]);
  return enabled ? drag : null;
}
