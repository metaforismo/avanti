import { describe, expect, it } from "vitest";
import { change, weekAnswer, weeklyActions, type WeekInput } from "./weekly-actions";

const counts = { intake: 0, submitted: 0, in_review: 0, needs_citizen: 0, ready: 0, closed: 0 };
const quiet: WeekInput = {
  queue: { counts, waitingOverdue: 0, erasureRequests: 0 },
  register: {
    avanti: { timed: 50, untimed: 9, answered: 50 },
    abituale: { timed: 50, answered: 50 },
    minimumSample: 50,
  },
  registerOn: true,
  admin: true,
  office: "",
};
const keys = (input: Partial<WeekInput>) => weeklyActions({ ...quiet, ...input }).map((a) => a.key);

describe("weeklyActions", () => {
  it("asks for nothing when nothing waits and the register is complete", () => {
    expect(keys({})).toEqual([]);
  });
  it("puts a legal term first, then who waits, then finished work, then the pilot", () => {
    expect(
      keys({
        queue: {
          counts: { ...counts, ready: 2, needs_citizen: 3 },
          waitingOverdue: 1,
          erasureRequests: 1,
        },
        register: { ...quiet.register!, abituale: { timed: 12, answered: 3 } },
      }),
    ).toEqual(["erasure", "overdue", "ready", "citizen", "usual"]);
  });
  it("keeps the office in the links to the queue, except the requests of the whole CAF", () => {
    const actions = weeklyActions({
      ...quiet,
      office: "loreto",
      queue: { counts: { ...counts, ready: 1 }, waitingOverdue: 2, erasureRequests: 1 },
    });
    expect(actions.map((a) => a.href)).toEqual([
      "/console?cancellazioni=1",
      "/console?stato=submitted&assegnatario=none&ordina=attesa&sportello=loreto",
      "/console?stato=ready&sportello=loreto",
    ]);
  });
  it("suggests the register to who can turn it on, never to operators", () => {
    expect(keys({ registerOn: false, register: null })).toEqual(["register"]);
    expect(keys({ registerOn: false, register: null, admin: false })).toEqual([]);
    // Still loading, or failed to load: never «turn it on» for a register that is on.
    expect(keys({ register: null })).toEqual([]);
  });
  it("stops asking for times once the sample is there", () => {
    const register = { ...quiet.register!, avanti: { timed: 49, untimed: 1, answered: 0 } };
    expect(keys({ register })).toEqual(["untimed"]);
    expect(keys({ register: { ...register, avanti: { ...register.avanti, timed: 50 } } })).toEqual(
      [],
    );
  });
  it("speaks of one and of many", () => {
    const [one] = weeklyActions({ ...quiet, queue: { ...quiet.queue, waitingOverdue: 1 } });
    expect(one!.title).toBe("Prendi 1 pratica che aspetta da troppo");
    const [many] = weeklyActions({
      ...quiet,
      queue: { ...quiet.queue, counts: { ...counts, needs_citizen: 4 } },
    });
    expect(many!.title).toBe("Senti i 4 cittadini che devono ancora rispondere");
  });
});

describe("weekAnswer and change", () => {
  it("a wait past the term is the answer, whatever else went well", () => {
    expect(weekAnswer({ casesSubmitted: 3, casesReady: 9 }, 1)).toMatch(/^1 pratica aspetta/);
    expect(weekAnswer({ casesSubmitted: 0, casesReady: 0 }, 0)).toMatch(/^Nessuna pratica/);
    expect(weekAnswer({ casesSubmitted: 9, casesReady: 3 }, 0)).toMatch(/arrivano più pratiche/);
    expect(weekAnswer({ casesSubmitted: 3, casesReady: 3 }, 0)).toMatch(/tiene il passo/);
  });
  it("says a change without judging it", () => {
    expect(change(5, 5)).toBe("come nei 7 giorni prima");
    expect(change(8, 5)).toBe("+3 sui 7 giorni prima");
    expect(change(2, 5)).toBe("−3 sui 7 giorni prima");
  });
});
