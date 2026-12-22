"use client";

import {
  Activity,
  AlertTriangle,
  BarChart3,
  CircleHelp,
  Inbox,
  LogOut,
  Menu,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  ScrollText,
  Settings,
  X,
} from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Route } from "next";
import type { LoginResponse, Operator } from "@avanti/contracts";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { Spinner } from "@/components/ui/spinner";
import { apiFetch, onAuthFailure } from "@/lib/api";
import { OperatorProvider } from "@/lib/console/operator-context";
import { announceSignOut, onSignOutElsewhere } from "@/lib/console/session-broadcast";
import {
  clearResourceCache,
  earlyRequestsSettled,
  prefetchResource,
  useResource,
} from "@/lib/console/use-resource";
import { nextUpPath } from "@/lib/console/next-up";
import { lastOfficePreference } from "@/lib/console/office-preference";
import { queueApiPath, readQueueParams } from "@/lib/console/queue-params";
import { cn } from "@/lib/cn";
import { isTyping, ShortcutsDialog } from "./shortcuts-dialog";
import { CommandPalette, type PaletteHandle } from "./command-palette";
import { initialsOf } from "@/lib/console/initials";
import { useRecentCases } from "@/lib/console/recent-cases";
import { PERFORMANCE_VIEWS } from "./performance-tabs";
import "./console-theme.css";
import "./motion.css";

type NavItem = {
  href: Route;
  label: string;
  icon: typeof Inbox;
  match: (path: string) => boolean;
  adminOnly?: boolean;
  /** Kept apart from the daily work, at the foot of the sidebar. */
  footer?: boolean;
};

const NAV: NavItem[] = [
  {
    href: "/console",
    label: "Pratiche",
    icon: Inbox,
    match: (p) => p === "/console" || p.startsWith("/console/pratiche"),
  },
  {
    href: "/console/rinnovi",
    label: "Rinnovi ISEE",
    icon: RefreshCw,
    match: (p) => p.startsWith("/console/rinnovi"),
  },
  {
    href: "/console/metriche",
    label: "Andamento",
    icon: BarChart3,
    match: (p) => /^\/console\/(metriche|rapporto|tempi)/.test(p),
  },
  {
    href: "/console/sportelli",
    label: "Sportelli e QR",
    icon: QrCode,
    match: (p) => p.startsWith("/console/sportelli"),
  },
  {
    href: "/console/impostazioni",
    label: "Impostazioni",
    icon: Settings,
    match: (p) => p.startsWith("/console/impostazioni"),
    adminOnly: true,
  },
  {
    href: "/console/registro",
    label: "Registro attività",
    icon: ScrollText,
    match: (p) => p.startsWith("/console/registro"),
    adminOnly: true,
  },
  {
    href: "/console/stato",
    label: "Stato del sistema",
    icon: Activity,
    match: (p) => p.startsWith("/console/stato"),
    adminOnly: true,
  },
  {
    href: "/console/aiuto",
    label: "Aiuto",
    icon: CircleHelp,
    match: (p) => p.startsWith("/console/aiuto"),
    footer: true,
  },
];

/*
 * What most screens never show, in chunks of their own (25 KB gzip off every console page): the
 * gates of a first sign-in (temporary password, two-step setup with its QR code library), loaded
 * when one is needed, and «Nuova pratica», fetched once the console is idle so that opening it
 * does not wait.
 */
const loadNewCase = () => import("./new-case-dialog");
const NewCaseDialog = dynamic(() => loadNewCase().then((m) => m.NewCaseDialog), { ssr: false });
const PasswordForm = dynamic(() => import("./admin/password-form").then((m) => m.PasswordForm), {
  ssr: false,
});
const MfaSetupFlow = dynamic(() => import("./mfa/setup-flow").then((m) => m.MfaSetupFlow), {
  ssr: false,
});
const MfaVerifyForm = dynamic(() => import("./mfa/verify-form").then((m) => m.MfaVerifyForm), {
  ssr: false,
});

/** How long the first screen waits for its own data after the session (see ConsoleShell). */
const EARLY_WAIT_MS = 1500;

export function ConsoleShell({ children }: { children: ReactNode }) {
  const me = useResource<LoginResponse>("/api/auth/me");
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  // The palette keeps its own open state: ⌘K re-renders the palette, not the whole console.
  const palette = useRef<PaletteHandle>(null);
  const openSearch = () => palette.current?.open();
  const [shortcuts, setShortcuts] = useState(false);
  const [expired, setExpired] = useState(false);
  const pathname = usePathname();

  // The page's own data is asked for together with the session, not after it: the pages mount
  // only once the session is known, which put a whole round trip in front of every first screen.
  // The first screen also waits for that data (a moment more than the session, both in flight
  // at once), up to EARLY_WAIT_MS: drawn with a skeleton instead, the queue jumped when a notice
  // arrived with its list (CLS 0.09–0.12 at 1440 px).
  const [early, setEarly] = useState(false);
  useEffect(() => {
    const path = window.location.pathname;
    if (path === "/console") {
      // The office is a guess until the operator is known: the queue's own choice, else the last
      // one made on this browser. A wrong guess costs one request, never a wrong list.
      const queue = readQueueParams(new URLSearchParams(window.location.search));
      const office = queue.office || lastOfficePreference() || "";
      prefetchResource(queueApiPath({ ...queue, office }));
      prefetchResource(nextUpPath(office));
    }
    const dossier = /^\/console\/pratiche\/([^/]+)(?:\/compila)?$/.exec(path);
    if (dossier)
      prefetchResource(`/api/cases/${encodeURIComponent(decodeURIComponent(dossier[1]!))}`);
    let active = true;
    void earlyRequestsSettled(EARLY_WAIT_MS).then(() => active && setEarly(true));
    return () => {
      active = false;
    };
  }, []);

  // A write can fail because the session ended (idle timeout, operator deactivated, password
  // reset by an admin) or because a permission changed (role, MFA now required). Ending: keep
  // the page and what is typed on it, and offer the way back. Narrowing: refetch the profile,
  // so menus and gates follow the new role at once.
  // Listening starts once the console is on screen; before that, a 401 goes to sign in.
  const { reload: reloadMe } = me;
  const shown = me.data !== null;
  useEffect(() => {
    if (!shown) return;
    return onAuthFailure(({ status }) => {
      if (status === 403) return reloadMe();
      clearResourceCache();
      setExpired(true);
    });
  }, [reloadMe, shown]);

  useEffect(() => {
    if (!shown) return;
    const id = window.setTimeout(() => {
      loadNewCase().catch(() => {});
    }, 1500);
    return () => window.clearTimeout(id);
  }, [shown]);

  // «Esci» in another tab ended this session too: leave its data, as that tab did.
  useEffect(
    () =>
      onSignOutElsewhere(() => {
        clearResourceCache();
        router.replace("/console/accedi");
      }),
    [router],
  );

  // «?» lists the shortcuts, as in most work tools; never while typing a question mark.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "?" || event.metaKey || event.ctrlKey || isTyping(event.target)) return;
      event.preventDefault();
      setShortcuts(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Close the mobile menu whenever navigation happens.
  useEffect(() => {
    const timer = window.setTimeout(() => setMenuOpen(false), 0);
    return () => window.clearTimeout(timer);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setMenuOpen(false);
      document.getElementById("console-menu-toggle")?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  const waiting = me.status === "loading" || (me.data !== null && !early);
  if (waiting || (me.status === "error" && !me.data)) {
    return (
      <div className="grid min-h-dvh place-items-center text-ink-3">
        {waiting ? (
          <Spinner label="Caricamento della console" className="size-6" />
        ) : (
          <Notice
            tone="danger"
            size="page"
            className="mx-4 max-w-md"
            title="Console non raggiungibile"
            action={
              <Button variant="secondary" onClick={() => void me.reload()}>
                Riprova
              </Button>
            }
          >
            {me.error?.message}
          </Notice>
        )}
      </div>
    );
  }

  const account = me.data!;

  // A reload between password and code keeps the half-open session: finish it here.
  if ("mfaRequired" in account) {
    return (
      <Gate
        title="Verifica in due passaggi"
        intro="Apri l’app di autenticazione sul telefono e scrivi il codice di Avanti."
      >
        <MfaVerifyForm onVerified={me.setData} onCancel={() => void signOut(router)} />
      </Gate>
    );
  }

  const operator = account;

  if (operator.mustChangePassword) {
    return (
      <OperatorProvider value={{ operator, reload: me.reload, replace: me.setData }}>
        <Gate
          title="Scegli la tua password"
          intro={`Per entrare nella console di ${operator.organization.name} scegli una password tua al posto di quella temporanea.`}
          onSignOut={() => void signOut(router)}
        >
          <PasswordForm submitLabel="Salva ed entra" onChanged={me.setData} temporary />
        </Gate>
      </OperatorProvider>
    );
  }

  if (operator.mustSetupMfa) {
    return (
      <Gate
        title="Attiva la verifica in due passaggi"
        intro={`${operator.organization.name} la richiede per entrare nella console: oltre alla password servirà un codice dall’app sul tuo telefono.`}
        wide
        onSignOut={() => void signOut(router)}
      >
        <MfaSetupFlow doneLabel="Entra nella console" onDone={() => void me.reload()} />
      </Gate>
    );
  }

  const visible = NAV.filter((item) => !item.adminOnly || operator.role === "admin");
  // «Compila» takes the whole window, beside the CAF's software: same session, search and
  // shortcuts, no sidebar. Its panes scroll, the page does not (unless the window is very low).
  const fullScreen = /^\/console\/pratiche\/[^/]+\/compila$/.test(pathname);

  return (
    <OperatorProvider value={{ operator, reload: me.reload, replace: me.setData }}>
      <a
        href="#contenuto"
        className="sr-only focus:not-sr-only focus:fixed focus:start-3 focus:top-3 focus:z-50 focus:rounded-sm focus:bg-contrast focus:px-4 focus:py-2 focus:text-on-contrast"
      >
        Vai al contenuto
      </a>
      {/* Citizens' names and file names can be one long unbroken word: wrap rather than overflow.
          The frame (sidebar on paper) holds the work on one white sheet: depth from a single
          tone step and a 1px edge, no shadow. On a phone the sheet is the whole screen. */}
      <div
        className={cn(
          "min-h-dvh bg-paper wrap-break-word",
          !fullScreen && "lg:grid lg:grid-cols-[14rem_1fr]",
        )}
      >
        <header
          className={cn(
            "sticky top-0 z-30 flex h-14 items-center justify-between bg-paper px-4 lg:hidden",
            fullScreen && "hidden",
          )}
        >
          <Link href="/console" className="rounded-sm">
            <Logo />
          </Link>
          <Button
            variant="ghost"
            size="icon"
            className="ms-auto"
            aria-label="Cerca"
            onClick={openSearch}
          >
            <Search className="size-5" aria-hidden />
          </Button>
          <Button
            id="console-menu-toggle"
            variant="ghost"
            size="icon"
            aria-label={menuOpen ? "Chiudi menu" : "Apri menu"}
            aria-expanded={menuOpen}
            aria-controls="console-menu"
            onClick={() => setMenuOpen((v) => !v)}
          >
            {menuOpen ? <X className="size-5" /> : <Menu className="size-5" />}
          </Button>
        </header>

        {/* Layers (DESIGN.md, «Strati della console»): 20 the page's own sticky and fixed bars
            (dossier bar, phone action bar, selection bar), 30 the shell's phone header and the
            session bar, 40 the phone menu, 50 what floats (dialogs, menus, tooltips, palette).
            The open menu also makes the page inert: a bar of the page can never take its taps. */}
        <div
          id="console-menu"
          className={cn(
            "flex-col overscroll-contain bg-paper lg:sticky lg:top-0 lg:z-auto lg:flex lg:h-dvh",
            menuOpen
              ? "fixed inset-x-0 top-14 bottom-0 z-40 flex animate-fade-in overflow-y-auto"
              : "hidden",
            fullScreen && "hidden lg:hidden",
          )}
        >
          <div className="hidden h-14 items-center px-4 lg:flex">
            <Link href="/console" className="rounded-sm">
              <Logo />
            </Link>
          </div>
          <div className="grid gap-1.5 px-2.5 pt-3 lg:pt-1">
            {/* Neutral, not filled: the one filled button on screen belongs to the page, and
                the frame carries no colour. */}
            <Button
              size="sm"
              variant="secondary"
              className="h-8 w-full justify-start px-2.5 ring-line"
              onClick={() => setCreating(true)}
            >
              <Plus className="size-4" aria-hidden />
              Nuova pratica
            </Button>
            {/* Drawn as a field: it is where the operator types to find a case. */}
            <button
              type="button"
              onClick={openSearch}
              aria-keyshortcuts="Meta+K Control+K"
              className="flex h-8 items-center gap-2.5 rounded-sm border border-line bg-surface px-2.5 text-sm text-ink-3 transition-colors duration-100 hover:border-line-strong hover:text-ink-2"
            >
              <Search className="size-4" aria-hidden />
              <span className="flex-1 text-start">Cerca</span>
              <Kbd className="hidden lg:inline-grid">⌘K</Kbd>
            </button>
          </div>
          <nav
            aria-label="Console"
            className="mt-4 flex min-h-0 flex-1 flex-col overflow-y-auto px-2.5"
          >
            <NavList items={visible.filter((item) => !item.adminOnly && !item.footer)} />
            {operator.role === "admin" && (
              <>
                <p className="mt-6 px-2.5 pb-1 text-[0.8125rem] text-ink-3">Amministrazione</p>
                <NavList items={visible.filter((item) => item.adminOnly)} />
              </>
            )}
            <RecentCases operatorId={operator.id} />
            <div className="mt-auto pt-4 pb-2">
              <NavList items={visible.filter((item) => item.footer)} />
            </div>
          </nav>
          <OperatorCard operator={operator} />
        </div>

        {/* overflow-clip, not hidden: the corners clip the page's sticky bars without making
            the sheet a scroll container, so the window keeps scrolling and sticky keeps working. */}
        <main
          id="contenuto"
          tabIndex={-1}
          inert={menuOpen || undefined}
          className={cn(
            "min-w-0 bg-surface outline-none",
            fullScreen
              ? "flex h-dvh min-h-[34rem] flex-col"
              : "min-h-[calc(100dvh-3.5rem)] lg:my-2 lg:me-2 lg:min-h-[calc(100dvh-1rem)] lg:overflow-clip lg:rounded-lg lg:border lg:border-line",
          )}
        >
          {expired && <SessionExpired />}
          {children}
        </main>
      </div>
      <NewCaseDialog open={creating} onOpenChange={setCreating} />
      <ShortcutsDialog open={shortcuts} onOpenChange={setShortcuts} />
      <CommandPalette
        ref={palette}
        onNewCase={() => setCreating(true)}
        onShortcuts={() => setShortcuts(true)}
        operatorId={operator.id}
        pages={visible.flatMap(({ href, label, icon }) => [
          { href, label, icon },
          // One entry in the sidebar, but each of its views can be asked for by name.
          ...(href === "/console/metriche"
            ? PERFORMANCE_VIEWS.filter(
                (view) => view.href !== href && (!view.adminOnly || operator.role === "admin"),
              ).map((view) => ({ href: view.href, label: view.label, icon }))
            : []),
        ])}
      />
    </OperatorProvider>
  );
}

/**
 * A full page load, not a client navigation: unsaved notes still get the browser's
 * "leave the page?" question before the operator goes to sign in again.
 */
function SessionExpired() {
  const login = () => {
    const next = encodeURIComponent(window.location.pathname + window.location.search);
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- see above
    window.location.assign(`/console/accedi?motivo=sessione&next=${next}`);
  };
  // A bar attached to the top edge of the page, not a card floating over it: it takes its own
  // room above the content and, sticky, stays in sight wherever the failed action was. Above
  // the page's own sticky bars (z-20): while the session is over, their actions can't work.
  return (
    <div role="alert" className="sticky top-14 z-30 bg-danger-wash text-danger lg:top-0">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2 px-4 py-2.5 sm:px-6 lg:items-center lg:gap-x-4 lg:px-8">
        <AlertTriangle className="mt-0.5 size-5 shrink-0 lg:mt-0" aria-hidden />
        <p className="min-w-0 flex-1 basis-72 text-body-sm">
          <strong className="font-semibold">La sessione è scaduta.</strong> Finché non accedi di
          nuovo, Avanti non può salvare. Se hai scritto qualcosa che non risulta salvato, copialo;
          dopo l’accesso tornerai su questa pagina.
        </p>
        <Button size="sm" className="ms-auto" onClick={login}>
          Accedi di nuovo
        </Button>
      </div>
    </div>
  );
}

function NavList({ items }: { items: NavItem[] }) {
  const pathname = usePathname();
  return (
    <ul className="grid gap-px">
      {items.map(({ href, label, icon: Icon, match }) => {
        const active = match(pathname);
        return (
          <li key={href}>
            <Link
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "group flex h-8 items-center gap-2.5 rounded-sm px-2.5 text-sm font-medium transition-colors duration-100",
                active ? "bg-sunk text-ink" : "text-ink-2 hover:bg-sunk/70 hover:text-ink",
              )}
            >
              {/* The active item is the grey pill alone: no colour in the frame. */}
              <Icon
                className={cn(
                  "size-4 shrink-0",
                  active ? "text-ink" : "text-ink-3 group-hover:text-ink-2",
                )}
                aria-hidden
              />
              {label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** The last dossiers opened in this browser session, one click away. */
function RecentCases({ operatorId }: { operatorId: string }) {
  const recent = useRecentCases(operatorId);
  const pathname = usePathname();
  if (recent.length === 0) return null;
  return (
    <div className="mt-6">
      <p className="px-2.5 pb-1 text-[0.8125rem] text-ink-3">Aperte di recente</p>
      {/* minmax(0, 1fr): a long name truncates instead of widening the column past the sidebar. */}
      <ul className="grid grid-cols-[minmax(0,1fr)] gap-0.5">
        {recent.slice(0, 5).map((item) => {
          const href = `/console/pratiche/${item.id}` as Route;
          const active = pathname === href;
          return (
            <li key={item.id}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                title={item.name ?? undefined}
                className={cn(
                  "block h-8 truncate rounded-sm px-2.5 py-1.5 text-sm leading-5 transition-colors duration-100",
                  active ? "bg-sunk text-ink" : "text-ink-2 hover:bg-sunk hover:text-ink",
                )}
              >
                {item.name ?? item.reference}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Leaves even if the request fails: the session expires server-side anyway. */
async function signOut(router: ReturnType<typeof useRouter>) {
  clearResourceCache();
  await apiFetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
  announceSignOut();
  router.replace("/console/accedi");
}

function OperatorCard({ operator }: { operator: Operator }) {
  const router = useRouter();
  const [leaving, setLeaving] = useState(false);

  async function logout() {
    setLeaving(true);
    await signOut(router);
  }

  return (
    <div className="flex items-center gap-2.5 px-3 py-3">
      <span
        aria-hidden
        className="grid size-8 shrink-0 place-items-center rounded-full bg-contrast font-display text-sm font-semibold text-on-contrast"
      >
        {initialsOf(operator.name)}
      </span>
      <div className="min-w-0 flex-1">
        <Link
          href="/console/account"
          title={operator.name}
          className="block truncate py-0.5 text-sm font-semibold hover:underline"
        >
          {operator.name}
        </Link>
        <p className="truncate text-[0.8125rem] text-ink-3" title={operator.organization.name}>
          {operator.organization.name}
        </p>
      </div>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Esci"
        onClick={() => void logout()}
        loading={leaving}
      >
        <LogOut className="rtl-flip size-4" />
      </Button>
    </div>
  );
}

function Gate({
  title,
  intro,
  wide = false,
  onSignOut,
  children,
}: {
  title: string;
  intro: string;
  wide?: boolean;
  onSignOut?: () => void;
  children: ReactNode;
}) {
  return (
    <main
      className={cn(
        "mx-auto grid min-h-dvh content-center px-4 py-12",
        wide ? "max-w-2xl" : "max-w-md",
      )}
    >
      <Logo />
      <PageHeader className="mt-8 mb-6" title={title} lead={intro} />
      {children}
      {onSignOut && (
        <p className="mt-8 border-t border-line pt-5 text-sm text-ink-2">
          Non è il tuo account o vuoi farlo più tardi?{" "}
          <button
            type="button"
            onClick={onSignOut}
            className="font-semibold text-stamp underline underline-offset-2"
          >
            Esci
          </button>
        </p>
      )}
    </main>
  );
}
