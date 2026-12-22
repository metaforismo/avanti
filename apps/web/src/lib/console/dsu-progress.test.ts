import { beforeEach, describe, expect, it, vi } from "vitest";

const KEY = "avanti:dsu-progress";
const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-12-21T10:00:00Z");
const SEEN = "2026-12-21T09:00:00.000Z";

function storage(initial: Record<string, string> = {}, broken = false) {
  const data = new Map(Object.entries(initial));
  const refuse = () => {
    throw new Error("blocked");
  };
  return {
    getItem: broken ? refuse : (key: string) => data.get(key) ?? null,
    setItem: broken ? refuse : (key: string, value: string) => void data.set(key, value),
  };
}
async function load(store = storage()) {
  vi.resetModules();
  vi.stubGlobal("localStorage", store);
  return { store, ...(await import("./dsu-progress")) };
}
beforeEach(() => vi.unstubAllGlobals());

describe("dsu progress", () => {
  it("keeps the marks of a case across a reload, ids only", async () => {
    const first = await load();
    first.markCopied("case-1", "A:m1:main:nome", SEEN, NOW);
    first.markCopied("case-1", "A:m1:main:nome", SEEN, NOW);
    first.markCopied("case-1", "A:m1:main:sesso", SEEN, NOW);
    const second = await load(first.store);
    expect(second.readProgress("case-1").done).toEqual(["A:m1:main:nome", "A:m1:main:sesso"]);
    expect(JSON.parse(first.store.getItem(KEY)!)).toEqual({
      "case-1": { seen: SEEN, at: NOW, done: ["A:m1:main:nome", "A:m1:main:sesso"] },
    });
  });

  it("returns the same object until something changes", async () => {
    const { readProgress, markCopied, unmarkCopied } = await load();
    markCopied("case-1", "a", SEEN, NOW);
    expect(readProgress("case-1")).toBe(readProgress("case-1"));
    expect(readProgress("other")).toBe(readProgress("another"));
    unmarkCopied("case-1", ["a", "never"], NOW);
    expect(readProgress("case-1").done).toEqual([]);
  });

  it("drops old cases and never keeps more than sixty", async () => {
    const { store, markCopied, readProgress } = await load();
    markCopied("old", "a", SEEN, NOW - 91 * DAY);
    for (let i = 0; i < 70; i++) markCopied(`case-${i}`, "a", SEEN, NOW + i);
    const kept = Object.keys(JSON.parse(store.getItem(KEY)!));
    expect(kept).toHaveLength(60);
    expect(readProgress("old").done).toEqual([]);
    expect(readProgress("case-69").done).toEqual(["a"]);
  });

  it("starts empty from damaged storage and works in memory without any", async () => {
    const damaged = await load(storage({ [KEY]: '{"case-1":{"done":"x"},"case-2":7' }));
    expect(damaged.readProgress("case-1").done).toEqual([]);
    const wrong = await load(storage({ [KEY]: '{"case-1":{"done":"x"}}' }));
    expect(wrong.readProgress("case-1").done).toEqual([]);
    const blocked = await load(storage({}, true));
    blocked.markCopied("case-1", "a", SEEN, NOW);
    expect(blocked.readProgress("case-1").done).toEqual(["a"]);
  });

  it("forgets a case", async () => {
    const { markCopied, forgetProgress, readProgress } = await load();
    markCopied("case-1", "a", SEEN, NOW);
    forgetProgress("case-1", NOW);
    expect(readProgress("case-1").done).toEqual([]);
  });
});
