"use client";

import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { useOperator } from "@/lib/console/operator-context";
import { cn } from "@/lib/cn";

/**
 * «Andamento», one question per view: what to do this week, whether the pilot is working, and the
 * register its proof comes from. The addresses are the ones these pages have always had.
 */
export const PERFORMANCE_VIEWS: { href: Route; label: string; adminOnly?: boolean }[] = [
  { href: "/console/metriche", label: "Questa settimana" },
  { href: "/console/rapporto", label: "Rapporto del pilota", adminOnly: true },
  { href: "/console/tempi", label: "Registro dei tempi" },
];

/** Links, not a tablist: each view is a page with its own address. */
export function PerformanceTabs() {
  const pathname = usePathname();
  const operator = useOperator();
  const nav = useRef<HTMLElement>(null);
  // On a phone the last view starts half outside: the one being read is brought in whole.
  useEffect(() => {
    const current = nav.current?.querySelector<HTMLElement>("[aria-current]");
    if (!nav.current || !current) return;
    const hidden =
      current.getBoundingClientRect().right - nav.current.getBoundingClientRect().right;
    if (hidden > 0) nav.current.scrollLeft += hidden + 4;
  }, [pathname]);
  return (
    <nav
      ref={nav}
      aria-label="Andamento"
      className="-mx-1 mb-5 [scrollbar-width:none] overflow-x-auto"
    >
      <ul className="flex w-max min-w-full gap-5 border-b border-line px-1">
        {PERFORMANCE_VIEWS.filter((view) => !view.adminOnly || operator.role === "admin").map(
          (view) => {
            const active = pathname === view.href;
            return (
              <li key={view.href}>
                <Link
                  href={view.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "-mb-px flex min-h-11 items-center border-b-2 text-sm whitespace-nowrap transition-colors duration-100 lg:min-h-10",
                    "focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-stamp focus-visible:outline-none focus-visible:ring-inset",
                    active
                      ? "border-ink font-semibold text-ink"
                      : "border-transparent text-ink-2 hover:text-ink",
                  )}
                >
                  {view.label}
                </Link>
              </li>
            );
          },
        )}
      </ul>
    </nav>
  );
}
