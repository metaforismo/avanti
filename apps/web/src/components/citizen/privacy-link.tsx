import { ShieldCheck } from "lucide-react";

/** The way into the sheet, at the foot of every step. */
export function PrivacyLink({ label, onOpen }: { label: string; onOpen: () => void }) {
  return (
    <div className="mt-12 border-t border-line pt-4">
      <button
        type="button"
        onClick={onOpen}
        className="inline-flex min-h-11 items-center gap-2 rounded-sm text-sm font-semibold text-ink-2 hover:text-ink"
      >
        <ShieldCheck className="size-4" aria-hidden />
        {label}
      </button>
    </div>
  );
}
