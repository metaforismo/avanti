"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch, ApiRequestError, authFailureHandled } from "@/lib/api";
import { forgetRecentCases } from "./recent-cases";

type Flags = {
  /** A different path is loading: the data shown belongs to the previous one. */
  refreshing: boolean;
  /** The same path is being fetched again (reload): the data shown may be out of date. */
  reloading: boolean;
};
export type Resource<T> =
  | ({ status: "loading"; data: null; error: null } & Flags)
  | ({ status: "ready"; data: T; error: null } & Flags)
  | ({ status: "error"; data: T | null; error: ApiRequestError } & Flags);

type Loaded<T> = {
  path: string | null;
  version: number;
  data: T | null;
  error: ApiRequestError | null;
};

/**
 * The last answer per path, in memory only (never browser storage): a screen opened again shows
 * what it showed before at once and refreshes behind it. Cleared on login, logout and 401, so a
 * colleague signing in on the same tab never sees the previous operator's data.
 */
const cache = new Map<string, unknown>();
const CACHE_SIZE = 50;

function remember(path: string, data: unknown) {
  cache.delete(path);
  cache.set(path, data);
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
}

/**
 * Rewrites cached answers in place (not their order): a change made on one screen shows at once
 * on another that opens from the cache. `update` returns null to leave an entry as it is.
 */
export function updateCached<T>(prefix: string, update: (data: T, path: string) => T | null) {
  for (const [path, data] of cache) {
    if (!path.startsWith(prefix)) continue;
    const next = update(data as T, path);
    if (next !== null) cache.set(path, next);
  }
}

/** What a screen last showed for `path`, without asking the server (null if never loaded). */
export function peekResource<T>(path: string): T | null {
  return cache.has(path) ? (cache.get(path) as T) : null;
}

/**
 * Requests started before the screen that needs them is on screen: the console shell asks for the
 * page's data together with the session check instead of after it (one round trip less on every
 * full load). The first `useResource` of that path takes the request over; an unclaimed one is
 * dropped after a few seconds rather than served stale.
 */
const early = new Map<string, { request: Promise<unknown>; at: number }>();
const EARLY_TTL = 10_000;

export function prefetchResource(path: string) {
  if (cache.has(path) || early.has(path)) return;
  const request = apiFetch(path);
  // In the cache as soon as it lands: a screen mounted after that draws it in its first frame,
  // without a skeleton that the data would then push around.
  request.then(
    (data) => {
      if (early.get(path)?.request === request) remember(path, data);
    },
    // Claimed or not, a failure here is the screen's to report, not an unhandled rejection.
    () => undefined,
  );
  early.set(path, { request, at: Date.now() });
}

/**
 * Resolves once every request started by `prefetchResource` has answered (or failed), or after
 * `limit` ms: the console shell holds its first screen until then (see ConsoleShell).
 */
export function earlyRequestsSettled(limit: number): Promise<void> {
  const pending = [...early.values()].map(({ request }) =>
    request.then(
      () => undefined,
      () => undefined,
    ),
  );
  if (pending.length === 0) return Promise.resolve();
  return Promise.race([
    Promise.all(pending).then(() => undefined),
    new Promise<void>((resolve) => window.setTimeout(resolve, limit)),
  ]);
}

/**
 * The early request for `path`, if still fresh. It is forgotten once its answer is used, not
 * when claimed: an effect cancelled before the answer (React runs them twice in development)
 * must find it again rather than send the same request a second time.
 */
function claimEarly<T>(path: string): { request: Promise<T>; used: () => void } | null {
  const entry = early.get(path);
  if (!entry) return null;
  const used = () => {
    if (early.get(path) === entry) early.delete(path);
  };
  if (Date.now() - entry.at > EARLY_TTL) {
    used();
    return null;
  }
  return { request: entry.request as Promise<T>, used };
}

/** Everything an operator's session leaves in this browser goes with it (logout, expiry, login). */
export function clearResourceCache() {
  cache.clear();
  early.clear();
  forgetRecentCases();
}

/**
 * GET a JSON resource. Previous data stays visible while a new path loads (`refreshing`),
 * so filters don't flash an empty screen. A 401 on a new screen sends the operator back to
 * login; on a background refresh of what is already shown it does not, because the page may
 * hold unsaved work: the console shell offers the way back to login instead.
 */
export function useResource<T>(path: string | null) {
  const router = useRouter();
  const [loaded, setLoaded] = useState<Loaded<T>>({
    path: null,
    version: 0,
    data: null,
    error: null,
  });
  const [version, setVersion] = useState(0);
  /** The path whose data was last loaded successfully, i.e. what the page shows. */
  const shown = useRef<string | null>(null);

  useEffect(() => {
    if (!path) return;
    let cancelled = false;
    // A reload asks the server again, never for the answer the shell got before the screen.
    const claimed = version === 0 ? claimEarly<T>(path) : null;
    (claimed?.request ?? apiFetch<T>(path))
      .then((data) => {
        if (cancelled) return;
        claimed?.used();
        remember(path, data);
        shown.current = path;
        setLoaded({ path, version, data, error: null });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        claimed?.used();
        const err =
          error instanceof ApiRequestError
            ? error
            : new ApiRequestError(0, "internal", "Errore imprevisto.");
        if (err.status === 404) cache.delete(path);
        // With a console on screen the shell shows «sessione scaduta» and keeps what is typed;
        // only a first load with nothing shown yet goes straight to sign in.
        if (err.status === 401 && shown.current !== path && !authFailureHandled()) {
          clearResourceCache();
          const next = encodeURIComponent(window.location.pathname + window.location.search);
          router.replace(`/console/accedi?motivo=sessione&next=${next}` as never);
          return;
        }
        setLoaded((current) => ({ path, version, data: current.data, error: err }));
      });
    return () => {
      cancelled = true;
    };
  }, [path, version, router]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const setData = useCallback(
    (data: T) => {
      if (path) remember(path, data);
      setLoaded((current) => ({ ...current, data, error: null }));
    },
    [path],
  );

  const cached = path !== null && loaded.path !== path && cache.has(path);
  const data = cached ? (cache.get(path) as T) : loaded.data;
  const refreshing = loaded.path !== path && !cached;
  const reloading = loaded.path === path && loaded.version !== version;

  const state: Resource<T> =
    loaded.error && !refreshing && !cached
      ? { status: "error", data, error: loaded.error, refreshing, reloading }
      : data !== null
        ? { status: "ready", data, error: null, refreshing, reloading }
        : { status: "loading", data: null, error: null, refreshing, reloading };

  return { ...state, reload, setData };
}
