import { describe, expect, it } from "vitest";
import { acceptedLanguage } from "./accept-language";

describe("acceptedLanguage", () => {
  it.each([
    [null, "it"],
    ["", "it"],
    ["it-IT,it;q=0.9,en;q=0.8", "it"],
    ["ar-EG,ar;q=0.9", "ar"],
    ["de-DE,de;q=0.9,uk;q=0.5", "uk"],
    ["en;q=0.3,bn;q=0.9", "bn"],
    ["fr;q=0,es", "es"],
    ["zh-CN", "it"],
    ["*", "it"],
    ["RO-ro", "ro"],
  ])("%s → %s", (header, expected) => {
    expect(acceptedLanguage(header)).toBe(expected);
  });
});
