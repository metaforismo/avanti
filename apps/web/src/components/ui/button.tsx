import { Slot } from "radix-ui";
import type { ComponentProps, MouseEvent as ReactMouseEvent } from "react";
import { cn } from "@/lib/cn";
import { Spinner } from "./spinner";

const variants = {
  // The fill has its own variables: the dark console fills with a deeper blue than the stamp
  // used for links and text (see components/console/console-theme.css); elsewhere it is stamp.
  primary:
    "bg-[var(--stamp-fill,var(--stamp))] text-[var(--on-stamp-fill,var(--on-stamp))] shadow-[inset_0_1px_0_rgb(255_255_255/0.14)] not-disabled:hover:bg-[var(--stamp-fill-hover,var(--stamp-hover))] not-disabled:active:bg-[var(--stamp-fill-hover,var(--stamp-hover))]",
  secondary: "bg-surface text-ink ring-1 ring-line-strong ring-inset not-disabled:hover:bg-sunk",
  ghost: "text-ink-2 not-disabled:hover:bg-sunk not-disabled:hover:text-ink",
  danger:
    "bg-surface text-danger ring-1 ring-danger/30 ring-inset not-disabled:hover:bg-danger-wash",
  marker: "bg-marker text-ink not-disabled:hover:bg-marker-hover",
  // A quiet call to action beside a primary one, or the main one inside a card.
  tinted: "bg-stamp-wash text-stamp not-disabled:hover:bg-folder not-disabled:active:bg-folder",
} as const;

const sizes = {
  sm: "h-8 gap-1.5 rounded-sm px-3 text-sm",
  md: "h-10 gap-2 rounded-sm px-4 text-body-sm",
  // Secondary actions on the citizen's phone: the 44px touch target, room for long translations.
  touch:
    "min-h-11 gap-2 rounded-sm px-4 py-2 text-body-sm leading-tight text-balance whitespace-normal",
  // Full-width calls to action: long translations wrap onto two balanced lines.
  lg: "min-h-12 gap-2.5 rounded-md px-5 py-2.5 text-base leading-tight text-balance whitespace-normal",
  icon: "size-10 rounded-sm",
  "icon-sm": "size-8 rounded-sm",
  // 44px: the touch target for icon-only actions on the citizen's phone.
  "icon-lg": "size-11 rounded-sm",
} as const;

export type ButtonProps = ComponentProps<"button"> & {
  variant?: keyof typeof variants;
  size?: keyof typeof sizes;
  loading?: boolean;
  asChild?: boolean;
};

// Module-level so server-rendered buttons never receive a function prop.
const preventWhileLoading = (event: ReactMouseEvent<HTMLButtonElement>) => event.preventDefault();

export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  asChild = false,
  className,
  children,
  disabled,
  onClick,
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot.Root : "button";
  return (
    <Comp
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center font-semibold whitespace-nowrap select-none",
        "transition-[background-color,color,box-shadow,transform] duration-150 ease-(--ease-out)",
        // Disabled reads as off, not as a paler colour: no hover, no press, the not-allowed cursor.
        "active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none disabled:saturate-50 disabled:active:scale-100 aria-busy:cursor-wait",
        variants[variant],
        // Windows high contrast drops the fill and the inset shadow: a filled key became bare text
        // («Inizia», perf audit A4). An outline in the system's button colour keeps it a key,
        // inside its box so nothing moves; only in forced colours.
        (variant === "primary" || variant === "marker" || variant === "tinted") &&
          "forced-colors:outline-2 forced-colors:-outline-offset-2 forced-colors:outline-[ButtonText]",
        sizes[size],
        className,
      )}
      // While loading the button stays focusable (aria-disabled, not disabled): a disabled
      // focused button drops keyboard and screen-reader focus to <body> mid-request.
      disabled={asChild ? undefined : disabled}
      aria-disabled={loading || undefined}
      aria-busy={loading || undefined}
      onClick={loading ? preventWhileLoading : onClick}
      {...props}
    >
      {asChild ? (
        children
      ) : (
        <>
          {loading && (
            <span className="absolute inset-0 grid place-items-center">
              <Spinner className="size-4" />
            </span>
          )}
          {/* The visible label is hidden to keep the width; hidden text drops out of the
              accessible name, so screen readers get this copy while loading. */}
          {loading && <span className="sr-only">{children}</span>}
          <span className={cn("contents", loading && "invisible")}>{children}</span>
        </>
      )}
    </Comp>
  );
}
