"use client";

import { useEffect, useState } from "react";
import { Spinner } from "@/components/ui/spinner";
import { apiDownload, ApiRequestError } from "@/lib/api";

/** After this long a preview that is still loading gets a way out: the download. */
const SLOW_MS = 8000;

/**
 * The page about to appear, in proportion: a sheet with its edge, a spinner and what is
 * happening. The decision beside it already works, the automatic check is there. Past 8 s it
 * offers the file itself.
 */
export function PreviewLoading({ onDownload }: { onDownload: () => void }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setSlow(true), SLOW_MS);
    return () => window.clearTimeout(id);
  }, []);
  return (
    <div role="status" className="grid min-h-[70dvh] place-items-center p-6">
      <div className="grid aspect-[3/4] h-[min(70dvh,calc(100dvh-9rem))] max-w-full place-content-center justify-items-center gap-3 rounded-xs border border-line bg-surface p-6 text-center">
        <Spinner className="size-5 text-ink-3" />
        <p className="text-[0.8125rem] text-ink-3">Carico l’anteprima…</p>
        {slow && (
          <button
            type="button"
            onClick={onDownload}
            className="text-[0.8125rem] font-semibold text-stamp underline underline-offset-2"
          >
            Non si carica? Scarica il file
          </button>
        )}
      </div>
    </div>
  );
}

type State =
  { kind: "loading" } | { kind: "ready"; src: string } | { kind: "error"; message: string | null };

/**
 * Files are always served as attachments (a citizen's upload must never render as a page of
 * this origin), so the PDF is fetched and shown from a local blob URL instead.
 */
export function PdfPreview({
  url,
  title,
  onDownload,
}: {
  url: string;
  title: string;
  onDownload: () => void;
}) {
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    let src: string | null = null;
    let cancelled = false;
    apiDownload(url)
      .then(({ blob }) => {
        if (cancelled) return;
        src = URL.createObjectURL(new Blob([blob], { type: "application/pdf" }));
        setState({ kind: "ready", src });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        // A file that is fine but not previewable keeps the generic hint; a session that ended
        // or a lost connection says so.
        const known = error instanceof ApiRequestError && [0, 401, 429].includes(error.status);
        setState({ kind: "error", message: known ? (error as ApiRequestError).message : null });
      });
    return () => {
      cancelled = true;
      if (src) URL.revokeObjectURL(src);
    };
  }, [url]);

  if (state.kind === "loading") return <PreviewLoading onDownload={onDownload} />;
  if (state.kind === "error") {
    return (
      <p role="alert" className="mx-auto max-w-sm p-8 text-center text-body-sm text-ink-2">
        Anteprima non disponibile.{" "}
        {state.message ?? "Usa il pulsante di download per aprire il file."}
      </p>
    );
  }
  return <iframe src={state.src} title={title} className="size-full min-h-[70dvh]" />;
}
