"use client";

import { Download, FileText, Maximize2, Minimize2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { CaseDossier, DocumentSummary } from "@avanti/contracts";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { apiDownload, ApiRequestError } from "@/lib/api";
import { memberSuffix } from "@/lib/console/labels";
import { cn } from "@/lib/cn";

type File =
  { kind: "loading" } | { kind: "ready"; src: string } | { kind: "error"; message: string };
/** Files kept on screen behind the current one: going back to a file keeps its scroll. */
const KEPT = 4;

export const documentName = (doc: DocumentSummary) => doc.analysis?.detectedLabel ?? doc.fileName;

/**
 * The files of the case, each fetched once and kept while the page is open: a field after field
 * walk goes back and forth between two of them, and every request is an access in the case's
 * log. For the same reason nothing is fetched before it is shown.
 */
export function useDocumentFiles(
  caseId: string,
  documents: DocumentSummary[],
  openId: string | null,
) {
  const [files, setFiles] = useState<Record<string, File>>({});
  const [attempt, setAttempt] = useState(0);
  const requested = useRef(new Set<string>());
  const urls = useRef<string[]>([]);
  const open = documents.find((doc) => doc.id === openId);
  const id = open && open.mimeType !== "image/heic" ? open.id : null;
  const type = open?.mimeType;

  useEffect(() => {
    if (!id || requested.current.has(id)) return;
    requested.current.add(id);
    apiDownload(`/api/cases/${encodeURIComponent(caseId)}/documents/${id}/file`)
      .then(({ blob }) => {
        const src = URL.createObjectURL(new Blob([blob], { type }));
        urls.current.push(src);
        setFiles((all) => ({ ...all, [id]: { kind: "ready", src } }));
      })
      .catch((error: unknown) => {
        requested.current.delete(id);
        const known = error instanceof ApiRequestError && [0, 401, 429].includes(error.status);
        setFiles((all) => ({
          ...all,
          [id]: { kind: "error", message: known ? (error as ApiRequestError).message : "" },
        }));
      });
  }, [caseId, id, type, attempt]);

  useEffect(() => {
    const made = urls.current;
    const asked = requested.current;
    return () => {
      // Development mounts twice: what was revoked must be asked for again.
      made.splice(0).forEach((src) => URL.revokeObjectURL(src));
      asked.clear();
      setFiles({});
    };
  }, []);

  const retry = () => {
    if (!id) return;
    setFiles(({ [id]: _failed, ...rest }) => rest);
    setAttempt((n) => n + 1);
  };
  return { files, retry };
}

export type DocumentFiles = ReturnType<typeof useDocumentFiles>;

/** The file beside the fields: tabs for the others, the preview, nothing to decide here. */
export function DocumentPane({
  dossier,
  files,
  openId,
  page,
  onOpen,
  tabs = true,
}: {
  dossier: CaseDossier;
  files: DocumentFiles;
  openId: string | null;
  page: number | null;
  onOpen: (doc: DocumentSummary) => void;
  tabs?: boolean;
}) {
  const { documents } = dossier;
  const open = documents.find((doc) => doc.id === openId) ?? null;
  const [recent, setRecent] = useState<string[]>([]);
  if (open && recent[0] !== open.id)
    setRecent([open.id, ...recent.filter((id) => id !== open.id)].slice(0, KEPT));

  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    list.current
      ?.querySelector('[aria-pressed="true"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [openId]);

  if (documents.length === 0)
    return (
      <div className="grid h-full place-content-center justify-items-center gap-3 bg-sunk p-8 text-center">
        <FileText className="size-6 text-ink-3" aria-hidden />
        <p className="max-w-64 text-sm text-ink-2">Nessun documento in questo fascicolo.</p>
      </div>
    );

  return (
    <div className="flex h-full min-h-0 flex-col bg-sunk">
      {tabs && (
        <ul
          ref={list}
          aria-label="Documenti: mostra il file e i suoi campi"
          className="flex h-14 shrink-0 [scrollbar-width:thin] items-center gap-1 overflow-x-auto border-b border-line bg-paper px-3"
        >
          {documents.map((doc) => {
            const active = doc.id === openId;
            const item = dossier.checklist.find((entry) => entry.id === doc.checklistItemId);
            const person = item ? memberSuffix(item) : null;
            return (
              <li key={doc.id} className="shrink-0 scroll-mx-3">
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => onOpen(doc)}
                  className={cn(
                    "flex h-11 max-w-64 flex-col items-start justify-center rounded-sm border px-2.5 text-start transition-colors duration-100",
                    active
                      ? "border-line-strong bg-surface text-ink"
                      : "border-transparent text-ink-2 hover:bg-sunk hover:text-ink",
                  )}
                >
                  <span
                    dir="auto"
                    className="max-w-full truncate text-sm leading-[1.125rem] font-medium"
                  >
                    {item?.title ?? documentName(doc)}
                  </span>
                  {person && (
                    <span dir="auto" className="max-w-full truncate text-xs leading-4 text-ink-3">
                      {person}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="relative min-h-0 flex-1">
        {!open && (
          <p className="grid h-full place-content-center p-8 text-center text-sm text-ink-3">
            Scegli un documento, o un campo che ne ha uno.
          </p>
        )}
        {recent.map((id) => {
          const doc = documents.find((entry) => entry.id === id);
          if (!doc) return null;
          const active = id === openId;
          return (
            <div key={id} hidden={!active} className="absolute inset-0 overflow-auto">
              <Preview
                doc={doc}
                file={files.files[id] ?? { kind: "loading" }}
                page={active ? page : null}
                url={`/api/cases/${encodeURIComponent(dossier.id)}/documents/${doc.id}/file`}
                onRetry={files.retry}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Preview({
  doc,
  file,
  page,
  url,
  onRetry,
}: {
  doc: DocumentSummary;
  file: File;
  page: number | null;
  url: string;
  onRetry: () => void;
}) {
  // The last page asked for stays while the file is behind another one: hiding it must not
  // reload it.
  const [shownPage, setShownPage] = useState(page);
  if (page !== null && page !== shownPage) setShownPage(page);

  if (doc.mimeType === "image/heic")
    return (
      <div className="grid h-full place-content-center justify-items-center gap-3 p-8 text-center text-sm text-ink-2">
        <p className="max-w-72">
          Il browser non mostra le foto HEIC: scarica il file per leggerlo.
        </p>
        <Button asChild size="sm" variant="secondary">
          <a href={url} download={doc.fileName}>
            <Download className="size-4" aria-hidden />
            Scarica
          </a>
        </Button>
      </div>
    );
  if (file.kind === "loading")
    return (
      <div role="status" className="grid h-full place-content-center text-ink-3">
        <Spinner label="Carico il documento" />
      </div>
    );
  if (file.kind === "error")
    return (
      <div
        role="alert"
        className="grid h-full place-content-center justify-items-center gap-3 p-8 text-center text-sm text-ink-2"
      >
        <p>Anteprima non disponibile. {file.message}</p>
        <Button size="sm" variant="secondary" onClick={onRetry}>
          Riprova
        </Button>
      </div>
    );
  if (doc.mimeType === "application/pdf")
    return (
      <iframe
        // The page is read only when the viewer loads: another page is another load.
        key={shownPage ?? 1}
        src={`${file.src}#page=${shownPage ?? 1}&navpanes=0&view=FitH`}
        title={documentName(doc)}
        className="block size-full"
      />
    );
  return <Photo src={file.src} alt={documentName(doc)} />;
}

/** A phone photo of a card: fitted to the pane, or at twice its width to read the small print. */
function Photo({ src, alt }: { src: string; alt: string }) {
  const [large, setLarge] = useState(false);
  return (
    <div className="relative h-full">
      <div className="grid h-full place-items-center overflow-auto p-4">
        {/* eslint-disable-next-line @next/next/no-img-element -- authenticated private file */}
        <img
          src={src}
          alt={alt}
          className={cn(
            "rounded-xs bg-surface ring-1 ring-line",
            large ? "w-[200%] max-w-none" : "max-h-full max-w-full object-contain",
          )}
        />
      </div>
      <Button
        size="icon"
        variant="secondary"
        aria-label={large ? "Adatta al riquadro" : "Ingrandisci"}
        onClick={() => setLarge(!large)}
        className="absolute end-4 bottom-4"
      >
        {large ? (
          <Minimize2 className="size-4" aria-hidden />
        ) : (
          <Maximize2 className="size-4" aria-hidden />
        )}
      </Button>
    </div>
  );
}
