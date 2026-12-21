import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  lastOfficePreference,
  readOfficePreference,
  resolveOffice,
  saveOfficePreference,
} from "./office-preference";

const two = [{ id: "centro" }, { id: "loreto" }];

describe("resolveOffice", () => {
  it("has nothing to choose in a CAF with one office", () => {
    expect(resolveOffice({ linked: "centro", preferred: "centro", offices: [two[0]!] })).toBe("");
    expect(resolveOffice({ linked: null, preferred: null, offices: [] })).toBe("");
  });
  it("a link that names an office wins over the remembered one", () => {
    expect(resolveOffice({ linked: "centro", preferred: "loreto", offices: two })).toBe("centro");
  });
  it("without one in the link, the operator's own last choice", () => {
    expect(resolveOffice({ linked: null, preferred: "loreto", offices: two })).toBe("loreto");
    expect(resolveOffice({ linked: "", preferred: "loreto", offices: two })).toBe("loreto");
    expect(resolveOffice({ linked: null, preferred: "", offices: two })).toBe("");
    expect(resolveOffice({ linked: null, preferred: null, offices: two })).toBe("");
  });
  it("an office that is gone, or someone else's, means every office", () => {
    expect(resolveOffice({ linked: "chiuso", preferred: "loreto", offices: two })).toBe("");
    expect(resolveOffice({ linked: null, preferred: "chiuso", offices: two })).toBe("");
  });
});

describe("office preference storage", () => {
  let store: Map<string, string>;
  beforeEach(() => {
    store = new Map();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("remembers each operator's office on a shared desk computer", () => {
    saveOfficePreference("anna", "loreto");
    saveOfficePreference("bruno", "");
    expect(readOfficePreference("anna")).toBe("loreto");
    expect(readOfficePreference("bruno")).toBe("");
    expect(readOfficePreference("carla")).toBeNull();
    expect(lastOfficePreference()).toBe("");
    saveOfficePreference("anna", "centro");
    expect(lastOfficePreference()).toBe("centro");
  });
  it("a damaged value is no preference, not an error", () => {
    store.set("avanti:queue-office", "{not json");
    expect(readOfficePreference("anna")).toBeNull();
    store.set("avanti:queue-office", JSON.stringify({ last: 3, byOperator: { anna: 7 } }));
    expect(readOfficePreference("anna")).toBeNull();
    expect(lastOfficePreference()).toBeNull();
  });
  it("blocked storage never breaks the queue", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    });
    expect(() => saveOfficePreference("anna", "loreto")).not.toThrow();
    expect(readOfficePreference("anna")).toBeNull();
  });
});
