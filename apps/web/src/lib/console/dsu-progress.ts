"use client";

import { useSyncExternalStore } from "react";

/**
 * Which fields of a DSU have already been copied into the CAF's software, kept on this browser
 * so that a reload, a colleague on the same PC or the next morning starts where the work stopped.
 *
 * It holds case and field ids only, never a value, nor a digest of one: a digest of «M» or «F»
 * gives the value back. `seen` is the version of the case the last copy was made from: if the
 * answers changed after it, the workbench says so (see `changedSince`).
 */
type Entry = { seen: string; at: number; done: string[] };
type Stored = Record<string, Entry>;

const KEY = "avanti:dsu-progress";
const MAX_CASES = 60;
const MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;

const listeners = new Set<() => void>();
let raw: string | null = null;
let stored: Stored = {};
const NOTHING: Entry = { seen: "", at: 0, done: [] };

function isEntry(value: unknown): value is Entry {
  if (!value || typeof value !== "object") return false;
  const { seen, at, done } = value as Partial<Entry>;
  return (
    typeof seen === "string" &&
    typeof at === "number" &&
    Array.isArray(done) &&
    done.every((id) => typeof id === "string")
  );
}

/** Same object until the storage changes: `useSyncExternalStore` compares by identity. */
function read(): Stored {
  let next: string | null;
  try {
    next = localStorage.getItem(KEY);
  } catch {
    // Blocked storage: the marks last as long as the page.
    return stored;
  }
  if (next === raw) return stored;
  raw = next;
  try {
    const parsed: unknown = JSON.parse(next ?? "{}");
    stored = Object.fromEntries(
      Object.entries(parsed && typeof parsed === "object" ? parsed : {}).filter(
        (entry): entry is [string, Entry] => isEntry(entry[1]),
      ),
    );
  } catch {
    stored = {};
  }
  return stored;
}

function write(caseId: string, entry: Entry | null, now: number) {
  const others = Object.entries(read())
    .filter(([id, value]) => id !== caseId && now - value.at < MAX_AGE_MS)
    .sort(([, a], [, b]) => b.at - a.at)
    .slice(0, MAX_CASES - 1);
  stored = Object.fromEntries(entry ? [[caseId, entry], ...others] : others);
  const next = JSON.stringify(stored);
  try {
    localStorage.setItem(KEY, next);
    raw = next;
  } catch {
    // Private mode or storage full: kept in memory.
  }
  for (const listener of listeners) listener();
}

export function markCopied(
  caseId: string,
  fieldId: string,
  seen: string,
  now: number = Date.now(),
) {
  const { done } = read()[caseId] ?? NOTHING;
  write(caseId, { seen, at: now, done: [...new Set([...done, fieldId])] }, now);
}

export function unmarkCopied(
  caseId: string,
  fieldIds: readonly string[],
  now: number = Date.now(),
) {
  const entry = read()[caseId];
  if (!entry || !fieldIds.some((id) => entry.done.includes(id))) return;
  write(caseId, { ...entry, done: entry.done.filter((id) => !fieldIds.includes(id)) }, now);
}

/** The operator has seen that the case changed: the marks count from this version on. */
export function acceptVersion(caseId: string, seen: string, now: number = Date.now()) {
  const entry = read()[caseId];
  if (entry) write(caseId, { ...entry, seen, at: now }, now);
}

export function forgetProgress(caseId: string, now: number = Date.now()) {
  if (read()[caseId]) write(caseId, null, now);
}

export const readProgress = (caseId: string): Entry => read()[caseId] ?? NOTHING;

function subscribe(listener: () => void) {
  listeners.add(listener);
  // Another window of the same browser: the narrow strip and the dossier stay in step.
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

export function useDsuProgress(caseId: string): Entry {
  return useSyncExternalStore(
    subscribe,
    () => readProgress(caseId),
    () => NOTHING,
  );
}
