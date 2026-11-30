"use client";

import dynamic from "next/dynamic";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import type { CitizenCase, CitizenContact, Language } from "@avanti/contracts";
import {
  directionOf,
  useBrowserLanguage,
  useDocumentLanguage,
} from "@/lib/citizen/document-language";
import { Skeleton } from "@/components/ui/skeleton";
import { AssistantContext, type AssistantFocus } from "@/lib/citizen/assistant";
import { provideCatalog, useCatalog, type Catalog } from "@/lib/citizen/catalog-loader";
import { forgetCaseToken } from "@/lib/citizen/local-cases";
import type { CitizenMessages, Widen } from "@/lib/citizen/messages-core";
import {
  useCitizenCase,
  type CitizenCaseApi,
  type InitialCase,
} from "@/lib/citizen/use-citizen-case";
import { resolveView, STEP_TITLE_ID, type View } from "@/lib/citizen/view";
import { CitizenHeader } from "./citizen-header";
import { ErrorScreen } from "./error-screen";
import { PrivacyLink } from "./privacy-link";
import { ArrivingLine, StalledNotice } from "./stalled-notice";
import "./citizen.css";

export type { View };

export type StepProps = {
  api: CitizenCaseApi;
  data: CitizenCase;
  m: Widen<CitizenMessages>;
  goTo: (view: View | null) => void;
  /** Capability token, needed to build file URLs. */
  token: string;
  /** Review form values survive going back to edit answers or documents. */
  draft: ContactDraft;
  setDraft: (draft: ContactDraft) => void;
};

export type ContactDraft = Partial<CitizenContact> & {
  note?: string;
  /** The ISEE renewal reminder box, as the citizen left it. */
  renewalConsent?: boolean;
};

/*
 * Each step is its own chunk: the first paint needs only the step on screen. The page renders it
 * on the server, and next/dynamic preloads its chunk with the HTML; the steps around it are
 * fetched while the citizen reads (usePrefetchAround), so moving on never waits for code.
 */
const STEP_MODULES = {
  need: () => import("./need-step"),
  interview: () => import("./conversation-step"),
  documents: () => import("./documents-step"),
  review: () => import("./review-step"),
  submitted: () => import("./done-step"),
} satisfies Record<View, () => Promise<unknown>>;

const NeedStep = dynamic(() => STEP_MODULES.need().then((module) => module.NeedStep));
const ConversationStep = dynamic(() =>
  STEP_MODULES.interview().then((module) => module.ConversationStep),
);
const DocumentsStep = dynamic(() =>
  STEP_MODULES.documents().then((module) => module.DocumentsStep),
);
const ReviewStep = dynamic(() => STEP_MODULES.review().then((module) => module.ReviewStep));
const DoneStep = dynamic(() => STEP_MODULES.submitted().then((module) => module.DoneStep));

// Opened on demand: mounted at the first open, their code fetched while the page is idle.
const loadAssistant = () => import("./assistant-sheet");
const loadPrivacy = () => import("./privacy-sheet");
const loadTicket = () => import("./ticket-sheet");
const AssistantSheet = dynamic(() => loadAssistant().then((module) => module.AssistantSheet), {
  ssr: false,
});
const PrivacySheet = dynamic(() => loadPrivacy().then((module) => module.PrivacySheet), {
  ssr: false,
});
const TicketSheet = dynamic(() => loadTicket().then((module) => module.TicketSheet), {
  ssr: false,
});

const SUBMITTED_STATUSES = new Set(["submitted", "in_review", "ready", "closed"]);

const STEP_ORDER: Record<View, number> = {
  need: 0,
  interview: 1,
  documents: 2,
  review: 3,
  submitted: 4,
};
const VIEWS = Object.keys(STEP_ORDER) as View[];

/** Data Saver (Chromium only): nothing beyond what the page needs. */
function saveData() {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return connection?.saveData === true;
}

/** The code of the steps next to this one, and of the sheets, once the page has settled. */
function usePrefetchAround(view: View | null) {
  useEffect(() => {
    if (!view || saveData()) return;
    const at = STEP_ORDER[view];
    const run = () => {
      for (const other of VIEWS)
        if (Math.abs(STEP_ORDER[other] - at) === 1) STEP_MODULES[other]().catch(() => {});
      loadAssistant().catch(() => {});
      loadPrivacy().catch(() => {});
      loadTicket().catch(() => {});
    };
    let timer = 0;
    const schedule = () => {
      timer = window.setTimeout(run, 300);
    };
    if (document.readyState === "complete") schedule();
    else window.addEventListener("load", schedule, { once: true });
    return () => {
      window.removeEventListener("load", schedule);
      window.clearTimeout(timer);
    };
  }, [view]);
}

/**
 * Which way the citizen just moved, for the entrance of the new step: 1 forward, -1 back to
 * edit. Derived during render (React's "previous value" pattern) so the first frame of the new
 * step already slides the right way.
 */
function useStepDirection(view: View | null) {
  const [seen, setSeen] = useState<{ view: View | null; dir: 1 | -1 }>({ view, dir: 1 });
  if (seen.view !== view) {
    const dir =
      seen.view !== null && view !== null && STEP_ORDER[view] < STEP_ORDER[seen.view] ? -1 : 1;
    setSeen({ view, dir });
    return dir;
  }
  return seen.dir;
}

/** The tab's title in the language on screen: the bookmark and the screen reader read it. */
function usePageTitle(title: string | undefined) {
  useEffect(() => {
    if (title) document.title = `${title} · Avanti`;
  }, [title]);
}

const noSubscribe = () => () => {};

export function CitizenApp({
  token,
  initial = null,
  catalog,
}: {
  token: string;
  /** The case read with the page; null when the browser has to read it. */
  initial?: InitialCase;
  /** The interface strings of the case language, when it is not Italian. */
  catalog?: { language: Language; messages: Catalog };
}) {
  if (catalog) provideCatalog(catalog.language, catalog.messages);
  const api = useCitizenCase(token, initial);
  // Local navigation on top of the server step: going back to edit, or forward to review.
  const [view, setView] = useState<View | null>(null);
  const [draft, setDraft] = useState<ContactDraft>({});
  const [assistant, setAssistant] = useState<{ open: boolean; focus?: AssistantFocus }>({
    open: false,
  });
  const [assistantMounted, setAssistantMounted] = useState(false);
  const assistantApi = useMemo(
    () => ({
      open: (focus?: AssistantFocus) => {
        setAssistantMounted(true);
        setAssistant({ open: true, focus });
      },
    }),
    [],
  );
  const firstStep = useRef(true);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [privacyMounted, setPrivacyMounted] = useState(false);
  const [ticketOpen, setTicketOpen] = useState(false);
  const [ticketMounted, setTicketMounted] = useState(false);
  // The citizen erased the practice from this page: the link is gone on purpose.
  const [erased, setErased] = useState(false);

  const { state } = api;
  // The server's HTML is readable at once but answers nothing until React runs: a word typed or
  // a form sent in that gap would be lost, or sent as a plain GET with the contact in the URL.
  // Inert until hydrated, so a tap waits instead of losing anything.
  const hydrated = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
  useEffect(() => {
    if (state.kind === "error" && (state.code === "link_expired" || state.code === "not_found")) {
      forgetCaseToken(token);
    }
  }, [state, token]);

  // Every step change starts from the top, including server-driven ones (e.g. after submit).
  const stepKey =
    state.kind === "ready" ? `${state.data.status}:${state.data.step}:${view}` : state.kind;
  // The step that came drawn in the server's HTML is on screen from the first frame (it holds
  // the LCP): it does not fade in again. Every step after it does.
  const [paintedStep] = useState(() => (initial?.kind === "ready" ? stepKey : null));
  useEffect(() => {
    window.scrollTo({ top: 0 });
    if (firstStep.current) {
      firstStep.current = state.kind !== "ready";
      return;
    }
    document.getElementById(STEP_TITLE_ID)?.focus({ preventScroll: true });
  }, [stepKey, state.kind]);

  const shownView: View | null =
    state.kind === "ready"
      ? SUBMITTED_STATUSES.has(state.data.status)
        ? "submitted"
        : resolveView(view, state.data)
      : null;
  const stepDir = useStepDirection(shownView);
  usePrefetchAround(shownView);

  const deviceLanguage = useBrowserLanguage();
  const wanted = state.kind === "ready" ? state.data.language : deviceLanguage;
  // The strings follow once downloaded; until then the page stays in the language it shows.
  const strings = useCatalog(wanted);
  const language = strings?.language ?? "it";
  useDocumentLanguage(language);
  usePageTitle(strings?.m.common.pageTitle);

  const goTo = (next: View | null) => {
    setView(next);
    window.scrollTo({ top: 0 });
  };

  if (!strings) return <LoadingShell label="" />;
  const m = strings.m;
  const dir = directionOf(language);

  if (erased) {
    return (
      <ErrorScreen
        title={m.privacy.deletedTitle}
        body={m.privacy.deletedBody}
        tone="done"
        lang={language}
        dir={dir}
      />
    );
  }

  if (state.kind === "loading") return <LoadingShell label={m.common.loading} m={m} />;

  if (state.kind === "error") {
    const expired = state.code === "link_expired";
    const missing = state.code === "not_found";
    return (
      <ErrorScreen
        title={
          expired ? m.errors.expiredTitle : missing ? m.errors.notFoundTitle : m.errors.generic
        }
        body={expired ? m.errors.expiredBody : missing ? m.errors.notFoundBody : m.errors.network}
        onRetry={expired || missing ? undefined : () => void api.retryLoad()}
        retryLabel={m.common.retry}
        lang={language}
        dir={dir}
      />
    );
  }

  const data = state.data;
  const submitted = SUBMITTED_STATUSES.has(data.status);
  const current: View = submitted ? "submitted" : resolveView(view, data);
  const props: StepProps = { api, data, m, goTo, token, draft, setDraft };

  return (
    <AssistantContext.Provider value={assistantApi}>
      <div lang={language} dir={dir} className="flex min-h-dvh flex-col" inert={!hydrated}>
        <a
          href="#contenuto"
          className="sr-only focus:not-sr-only focus:fixed focus:start-3 focus:top-3 focus:z-50 focus:rounded-sm focus:bg-contrast focus:px-4 focus:py-2 focus:text-on-contrast"
        >
          {m.common.skipToContent}
        </a>
        <CitizenHeader
          data={data}
          m={m}
          view={current}
          api={api}
          onNavigate={goTo}
          onOpenTicket={() => {
            setTicketMounted(true);
            setTicketOpen(true);
          }}
        />
        <main id="contenuto" className="mx-auto w-full max-w-xl flex-1 px-5 pt-6 pb-32">
          {/* One element per step, so each step enters on its own: it fades in and its blocks
              rise one after another (motion.ts); transform and opacity only, no layout. */}
          <div
            key={current}
            className={stepKey === paintedStep ? undefined : "cz-step"}
            style={{ "--step-dir": stepDir } as CSSProperties}
          >
            {current === "need" && <NeedStep {...props} />}
            {current === "interview" && <ConversationStep {...props} />}
            {current === "documents" && <DocumentsStep {...props} />}
            {current === "review" && <ReviewStep {...props} />}
            {current === "submitted" && <DoneStep {...props} />}
          </div>
          <PrivacyLink
            label={m.privacy.open}
            onOpen={() => {
              setPrivacyMounted(true);
              setPrivacyOpen(true);
            }}
          />
        </main>
        {privacyMounted && (
          <PrivacySheet
            open={privacyOpen}
            onOpenChange={setPrivacyOpen}
            m={m}
            language={language}
            orgName={data.organization.name}
            practice={{
              data,
              token,
              onChanged: () => void api.reload(),
              onErased: () => {
                forgetCaseToken(token);
                setPrivacyOpen(false);
                setErased(true);
              },
            }}
          />
        )}
        {ticketMounted && (
          <TicketSheet open={ticketOpen} onOpenChange={setTicketOpen} data={data} m={m} />
        )}
        {assistantMounted && (
          <AssistantSheet
            open={assistant.open}
            onOpenChange={(open) => setAssistant((a) => ({ ...a, open }))}
            focus={assistant.focus}
            view={current}
            data={data}
            m={m}
            token={token}
            onNavigate={goTo}
          />
        )}
      </div>
      {/* Outside the inert page: its reload link must work without any script, and the line that
          says the page is still arriving must be heard. */}
      <ArrivingLine label={m.common.loading} />
      <StalledNotice m={m} lang={language} dir={dir} />
    </AssistantContext.Provider>
  );
}

function LoadingShell({ label, m }: { label: string; m?: Widen<CitizenMessages> }) {
  return (
    <div className="min-h-dvh" aria-busy="true">
      <p role="status" className="sr-only">
        {label}
      </p>
      {/* The same shapes as the header and first step: the page fills in, it doesn't jump. */}
      <div className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-xl items-center gap-2 px-5 pt-[max(0.625rem,env(safe-area-inset-top))] pb-2.5">
          <div className="flex-1 space-y-2 py-1">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-24" />
          </div>
          <Skeleton className="h-11 w-20 rounded-full" />
          <Skeleton className="h-11 w-16 rounded-full" />
        </div>
      </div>
      <div className="mx-auto max-w-xl space-y-4 px-5 pt-8">
        <Skeleton className="h-9 w-3/4 rounded-sm" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="mt-8 h-36 rounded-lg" />
      </div>
      {m && <StalledNotice m={m} />}
    </div>
  );
}
