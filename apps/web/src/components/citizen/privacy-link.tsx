import { ShieldCheck } from "lucide-react";
import { LogoMark } from "@/components/brand/logo";
import { cn } from "@/lib/cn";

/** The way into the sheet, at the foot of every step, with Avanti's signature beside it. */
export function PrivacyLink({ label, onOpen }: { label: string; onOpen: () => void }) {
  return (
    <div className="mt-12 flex flex-wrap items-center justify-between gap-x-4 border-t border-line pt-4">
      <button
        type="button"
        onClick={onOpen}
        className="inline-flex min-h-11 items-center gap-2 rounded-sm text-sm font-semibold text-ink-2 hover:text-ink"
      >
        <ShieldCheck className="size-4" aria-hidden />
        {label}
      </button>
      <PoweredBy />
    </div>
  );
}

/**
 * The service the office uses, said once at the foot: the header belongs to the CAF (design audit
 * C9). A name, not a link: the citizen has nothing to do on Avanti's site.
 */
export function PoweredBy({ className }: { className?: string }) {
  return (
    <span
      translate="no"
      dir="ltr"
      className={cn("inline-flex items-center gap-1.5 text-[0.8125rem] text-ink-3", className)}
    >
      <LogoMark className="size-4" />
      Avanti
    </span>
  );
}
