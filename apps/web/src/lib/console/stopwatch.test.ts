import { expect, it } from "vitest";
import { STOPWATCH_LIMIT_MS, stopwatchMinutes } from "./stopwatch";

it("rounds to minutes, never to zero, and refuses a stopwatch forgotten on", () => {
  expect(stopwatchMinutes(0, 10_000)).toBe(1);
  expect(stopwatchMinutes(0, 12.6 * 60_000)).toBe(13);
  expect(stopwatchMinutes(0, STOPWATCH_LIMIT_MS)).toBe(180);
  expect(stopwatchMinutes(0, STOPWATCH_LIMIT_MS + 1)).toBeNull();
  expect(stopwatchMinutes(60_000, 0)).toBeNull();
  expect(stopwatchMinutes(NaN, 0)).toBeNull();
});
