import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearUnsent, forgetLost, lostFiles, noteUnsent } from "./unsent-files";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

describe("files lost with the page", () => {
  beforeEach(() => vi.stubGlobal("localStorage", memoryStorage()));

  it("tells the next visit once, and never counts this visit's uploads", () => {
    noteUnsent("a", 3);
    expect(lostFiles("a")).toBe(3);
    noteUnsent("a", 5);
    expect(lostFiles("a")).toBe(3);
    forgetLost("a");
    expect(lostFiles("a")).toBe(0);
  });

  it("says nothing when everything arrived, or the value makes no sense", () => {
    noteUnsent("b", 2);
    clearUnsent("b");
    expect(lostFiles("b")).toBe(0);
    localStorage.setItem("avanti:unsent:c", "molti");
    expect(lostFiles("c")).toBe(0);
  });

  it("stays silent without storage", () => {
    vi.stubGlobal("localStorage", undefined);
    expect(() => noteUnsent("d", 1)).not.toThrow();
    expect(lostFiles("d")).toBe(0);
  });
});
