import { describe, expect, it } from "vitest";
import {
  countedMinutes,
  IDLE_TIMER,
  pendingSeconds,
  workTimer,
  type WorkTimer,
  type WorkTimerEvent,
} from "./work-timer";

const MIN = 60_000;
const run = (events: WorkTimerEvent[], from: WorkTimer = IDLE_TIMER) =>
  events.reduce(workTimer, from);

describe("workTimer", () => {
  it("adds up the time between actions and stops at the last one before a pause", () => {
    const timer = run([
      { type: "start", at: 0 },
      { type: "activity", at: 2 * MIN },
      { type: "activity", at: 6 * MIN },
      { type: "pause", at: 7 * MIN },
      { type: "activity", at: 9 * MIN },
    ]);
    expect(countedMinutes(timer)).toBe(7);
    expect(timer.running).toBe(false);
  });
  it("counts exactly five minutes of silence, not a moment more, and offers the rest back", () => {
    expect(
      countedMinutes(
        run([
          { type: "start", at: 0 },
          { type: "activity", at: 5 * MIN },
        ]),
      ),
    ).toBe(5);
    const away = run([
      { type: "start", at: 0 },
      { type: "activity", at: 5 * MIN + 1 },
    ]);
    expect(countedMinutes(away)).toBe(0);
    expect(away.gapMs).toBe(5 * MIN + 1);
    expect(away.running).toBe(true);
    expect(countedMinutes(run([{ type: "keepGap" }], away))).toBe(5);
    expect(run([{ type: "dropGap" }], away)).toMatchObject({ pendingMs: 0, gapMs: null });
  });
  it("counts up to fifteen minutes with the tab hidden: the copy into the CAF's software", () => {
    const back = (at: number) =>
      run([
        { type: "start", at: 0 },
        { type: "hidden", at: MIN },
        { type: "activity", at },
      ]);
    expect(countedMinutes(back(16 * MIN))).toBe(16);
    expect(countedMinutes(back(17 * MIN))).toBe(1);
    // Back in view, the shorter limit applies again.
    expect(countedMinutes(run([{ type: "activity", at: 23 * MIN }], back(16 * MIN)))).toBe(16);
  });
  it("offers nothing after a silence longer than two hours", () => {
    expect(
      run([
        { type: "start", at: 0 },
        { type: "activity", at: 121 * MIN },
      ]).gapMs,
    ).toBeNull();
  });
  it("leaves the time to the tab in use: the same minutes are never counted twice", () => {
    const timer = run([
      { type: "start", at: 0 },
      { type: "hidden", at: MIN },
      { type: "elsewhere", at: 2 * MIN },
      { type: "hidden", at: 5 * MIN },
      { type: "activity", at: 10 * MIN },
      { type: "activity", at: 11 * MIN },
    ]);
    expect(countedMinutes(timer)).toBe(3);
  });
  it("keeps what a failed save did not deliver, and never loses the part of a second", () => {
    const timer = run([
      { type: "loaded", seconds: 120 },
      { type: "start", at: 0 },
      { type: "activity", at: 90_500 },
    ]);
    const sent = run([{ type: "sent", seconds: pendingSeconds(timer) }], timer);
    expect(sent).toMatchObject({ pendingMs: 500, savedSeconds: 210 });
    const failed = run([{ type: "failed", seconds: 90 }], sent);
    expect(failed).toMatchObject({ pendingMs: 90_500, savedSeconds: 120 });
    expect(countedMinutes(failed)).toBe(countedMinutes(timer));
  });
  it("a correction replaces the total, what was still to send included", () => {
    const timer = run([
      { type: "start", at: 0 },
      { type: "activity", at: 4 * MIN },
      { type: "corrected", seconds: 600 },
      { type: "activity", at: 6 * MIN },
    ]);
    expect(countedMinutes(timer)).toBe(12);
  });
  it("a clock set back never takes time away", () => {
    expect(
      run([
        { type: "start", at: 10 * MIN },
        { type: "activity", at: MIN },
      ]).pendingMs,
    ).toBe(0);
  });
});
