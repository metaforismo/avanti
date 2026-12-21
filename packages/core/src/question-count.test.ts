import { describe, expect, it } from "vitest";
import type { AnswerValue, Language, MemberRole, PracticeId, Question } from "@avanti/contracts";
import { NOBODY, getQuestions, type Answers } from "./catalog";
import { buildChecklist } from "./checklist";
import { buildDsuSheet } from "./dsu-sheet";
import { extractFacts } from "./extraction";
import { applyAnswer, editAnswer, nextQuestion } from "./interview";
import { buildHousehold } from "./household";

/**
 * The questions a family answers one by one, from the first story to the documents: the measure
 * behind the entry copy and the product review (P11). Facts drawn from the story count as one
 * confirmation card, as in the conversation; each question shown counts as one. Before the
 * December work (P1, P5, P11) the same families answered 28, 24, 28, 22, 20 and 18 questions.
 */
type Family = {
  story: string;
  language: Language;
  members: { role: MemberRole; firstName: string; income: boolean }[];
  accounts: { bank: string; type: "deposit" | "investment"; owner: number }[];
  housing: "rent" | "owned" | "hosted";
  vehicles: { label: string; owner: number }[];
};
const now = new Date("2027-01-12T10:00:00Z");

function answerFor(question: Question, answers: Answers, family: Family): AnswerValue {
  const people = buildHousehold(answers);
  const id = question.id;
  const index = Number(id.match(/_(\d+)$/)?.[1] ?? 0);
  if (id === "household_count") return family.members.length;
  if (id === "members")
    return family.members.map(({ role, firstName }) => ({ role, firstName, lastName: "Rossi" }));
  if (id === "housing") return family.housing;
  if (id === "accounts_count") return family.accounts.length;
  if (id === "vehicles_count") return family.vehicles.length;
  if (id === "properties_count") return 0;
  if (id === "income_members") {
    const earners = people.filter((_, position) => family.members[position]?.income);
    return earners.length ? earners.map((member) => member.id) : [NOBODY];
  }
  if (id.startsWith("income_present_"))
    return family.members[people.findIndex((m) => `income_present_${m.id}` === id)]!.income;
  if (id.startsWith("account_type_")) return family.accounts[index]!.type;
  if (id.startsWith("account_bank_")) return family.accounts[index]!.bank;
  if (id.startsWith("account_owner_")) return people[family.accounts[index]!.owner]!.id;
  if (id.startsWith("vehicle_label_")) return family.vehicles[index]!.label;
  if (id.startsWith("vehicle_owner_")) return people[family.vehicles[index]!.owner]!.id;
  if (question.kind === "yes_no") return false;
  throw new Error(`No simulated answer for ${id}`);
}

/** Proposals apply in catalog order as their questions open, like the API's confirmation. */
function confirmAll(practiceId: PracticeId, told: Answers, language: Language) {
  let answers: Answers = {};
  const left = new Map(Object.entries(told));
  let confirmed = 0;
  for (;;) {
    const open = getQuestions(practiceId, answers, language).find(
      (q) => left.has(q.id) && !Object.hasOwn(answers, q.id),
    );
    if (!open) break;
    answers = applyAnswer(practiceId, answers, open.id, left.get(open.id)!, language, now);
    left.delete(open.id);
    confirmed++;
  }
  // Confirming the household size keeps the relatives told in the story (P5).
  if (Object.hasOwn(answers, "household_count") && told.household_roles)
    answers = { ...answers, household_roles: told.household_roles };
  return { answers, confirmed };
}

function walk(family: Family) {
  const first = extractFacts(family.story, family.language);
  // A tie shows the two buttons: the citizen taps ISEE and the story is read again for it (P1).
  const practiceId = first.practiceId ?? "isee_ordinario";
  const told = first.practiceId ? first : extractFacts(family.story, family.language, practiceId);
  let { answers, confirmed } = confirmAll(practiceId, told.answers, family.language);
  const asked: string[] = [];
  for (let question = nextQuestion(practiceId, answers, family.language); question;) {
    asked.push(question.id);
    answers = applyAnswer(
      practiceId,
      answers,
      question.id,
      answerFor(question, answers, family),
      family.language,
      now,
    );
    question = nextQuestion(practiceId, answers, family.language);
    if (asked.length > 80) throw new Error("The interview does not end");
  }
  return { first, practiceId, cards: confirmed ? 1 : 0, confirmed, asked, answers };
}

const familyOfFour = (story: string): Family => ({
  story,
  language: "it",
  members: [
    { role: "richiedente", firstName: "Marco", income: true },
    { role: "coniuge", firstName: "Sara", income: true },
    { role: "figlio", firstName: "Luca", income: false },
    { role: "figlio", firstName: "Anna", income: false },
  ],
  accounts: [
    { bank: "Intesa Sanpaolo", type: "deposit", owner: 0 },
    { bank: "Postepay", type: "deposit", owner: 1 },
  ],
  housing: "rent",
  vehicles: [{ label: "Panda", owner: 0 }],
});

const FAMILIES: [string, Family, number][] = [
  [
    "famiglia di 4, «ISEE per l’assegno unico»",
    familyOfFour(
      "Devo fare l'ISEE per l'assegno unico e la mensa. Vivo con mia moglie e i nostri due figli, ho un conto Intesa e una Postepay, siamo in affitto e abbiamo una macchina.",
    ),
    17,
  ],
  [
    "famiglia di 4, racconto chiaro",
    familyOfFour(
      "Devo fare l'ISEE. Vivo con mia moglie e i nostri due figli, ho un conto Intesa e una Postepay, siamo in affitto e abbiamo una macchina.",
    ),
    17,
  ],
  ["famiglia di 4, solo «Devo fare l’ISEE»", familyOfFour("Devo fare l'ISEE"), 24],
  [
    "famiglia di 5 in arabo",
    {
      story: "أحتاج إلى عمل الـ ISEE، أعيش مع زوجتي وأطفالي الثلاثة، لدي حساب في Fineco",
      language: "ar",
      members: [
        { role: "richiedente", firstName: "Omar", income: true },
        { role: "coniuge", firstName: "Leila", income: false },
        { role: "figlio", firstName: "Adam", income: false },
        { role: "figlio", firstName: "Sara", income: false },
        { role: "figlio", firstName: "Yusuf", income: false },
      ],
      accounts: [{ bank: "Fineco", type: "deposit", owner: 0 }],
      housing: "rent",
      vehicles: [],
    },
    16,
  ],
  [
    "storia della homepage (madre)",
    {
      story:
        "Devo fare l'ISEE, vivo con mia madre, mio padre non vive con noi, ho un conto Fineco e una macchina.",
      language: "it",
      members: [
        { role: "richiedente", firstName: "Giulia", income: true },
        { role: "genitore", firstName: "Rosa", income: true },
      ],
      accounts: [{ bank: "Fineco", type: "deposit", owner: 0 }],
      housing: "rent",
      vehicles: [{ label: "Yaris", owner: 0 }],
    },
    17,
  ],
  [
    "persona sola",
    {
      story: "Devo fare l'ISEE, vivo da solo, ho un conto Fineco.",
      language: "it",
      members: [{ role: "richiedente", firstName: "Paolo", income: true }],
      accounts: [{ bank: "Fineco", type: "deposit", owner: 0 }],
      housing: "rent",
      vehicles: [],
    },
    15,
  ],
];

describe("questions per demo family", () => {
  it.each(FAMILIES)("%s", (_name, family, expected) => {
    const result = walk(family);
    expect(result.practiceId).toBe("isee_ordinario");
    expect(result.asked).toHaveLength(expected);
    // Nothing told in the story is asked again.
    for (const id of Object.keys(result.first.answers)) expect(result.asked).not.toContain(id);
  });
  it("the family of four told «per l'assegno unico» confirms its story and answers 11 fewer", () => {
    const result = walk(FAMILIES[0]![1]);
    expect(result.first.practiceId).toBe("isee_ordinario");
    // Size, home, accounts, both banks, the first type, vehicles: the Postepay needs no type.
    expect(result.confirmed).toBe(7);
    expect(result.asked).toHaveLength(28 - 11);
    expect(result.asked).not.toContain("household_count");
    expect(result.asked).not.toContain("account_type_1");
    expect(result.asked.filter((id) => id.startsWith("income"))).toEqual(["income_members"]);
  });
});

describe("one income question for the household (P11)", () => {
  const members = [
    { id: "a", role: "richiedente" as const, firstName: "Ada" },
    { id: "b", role: "coniuge" as const, firstName: "Leo" },
    { id: "c", role: "figlio" as const, firstName: "Eva" },
  ];
  const base: Answers = { household_count: 3, members };
  const ids = (answers: Answers) =>
    getQuestions("isee_ordinario", answers, "it")
      .map((q) => q.id)
      .filter((id) => id.startsWith("income"));

  it("checklist and DSU sheet are the same as with one question per person", () => {
    const grouped = applyAnswer("isee_ordinario", base, "income_members", ["a"], "it", now);
    // The form of a case opened before: one yes or no per person.
    const single = {
      ...base,
      income_present_a: true,
      income_present_b: false,
      income_present_c: false,
    };
    expect(ids(single)).toEqual(["income_present_a", "income_present_b", "income_present_c"]);
    const household = buildHousehold(base);
    const { income_members: _grouped, ...rest } = grouped;
    expect(rest).toEqual(single);
    const checklist = buildChecklist("isee_ordinario", grouped, household, "it");
    expect(checklist).toEqual(buildChecklist("isee_ordinario", single, household, "it"));
    expect(buildDsuSheet("isee_ordinario", grouped, household, checklist, [])).toEqual(
      buildDsuSheet("isee_ordinario", single, household, checklist, []),
    );
  });
  it("«Nessuno» means no one, and cannot be chosen with someone", () => {
    const none = applyAnswer("isee_ordinario", base, "income_members", [NOBODY], "it", now);
    expect([none.income_present_a, none.income_present_b, none.income_present_c]).toEqual([
      false,
      false,
      false,
    ]);
    expect(() =>
      applyAnswer("isee_ordinario", base, "income_members", ["a", NOBODY], "it", now),
    ).toThrow();
    expect(() => applyAnswer("isee_ordinario", base, "income_members", [], "it", now)).toThrow();
    expect(() =>
      applyAnswer("isee_ordinario", base, "income_members", ["stranger"], "it", now),
    ).toThrow();
  });
  it("a case opened with one question per person keeps them", () => {
    const legacy = { ...base, income_present_a: true };
    expect(ids(legacy)).toEqual(["income_present_a", "income_present_b", "income_present_c"]);
    expect(nextQuestion("isee_ordinario", legacy, "it")?.id).toBe("household_exceptions");
  });
  it("a person added after the household answered is asked alone", () => {
    const answered = applyAnswer("isee_ordinario", base, "income_members", ["a"], "it", now);
    const grown = {
      ...answered,
      household_count: 4,
      members: [...members, { id: "d", role: "genitore" as const, firstName: "Ugo" }],
    };
    expect(ids(grown)).toEqual(["income_members", "income_present_d"]);
  });
  it("answered again, the household question replaces every person's answer", () => {
    const answered = applyAnswer("isee_ordinario", base, "income_members", ["a", "b"], "it", now);
    const edited = editAnswer("isee_ordinario", answered, "income_members");
    expect(Object.keys(edited).filter((id) => id.startsWith("income"))).toEqual([]);
    const again = applyAnswer("isee_ordinario", answered, "income_members", ["c"], "it", now);
    expect([again.income_present_a, again.income_present_b, again.income_present_c]).toEqual([
      false,
      false,
      true,
    ]);
  });
  it("one person keeps the yes or no question", () => {
    expect(ids({ household_count: 1, members: [members[0]!] })).toEqual(["income_present_a"]);
  });
});

describe("questions that no longer need asking (P11)", () => {
  it("a Postepay or a savings book needs no question about its type", () => {
    let answers: Answers = { accounts_count: 2 };
    answers = applyAnswer("isee_ordinario", answers, "account_bank_0", "Postepay", "it", now);
    answers = applyAnswer("isee_ordinario", answers, "account_bank_1", "Intesa", "it", now);
    expect(answers.account_type_0).toBe("deposit");
    expect(answers.account_type_1).toBeUndefined();
  });
  it("a type already given is not overwritten by the name", () => {
    let answers: Answers = { accounts_count: 1, account_type_0: "investment" };
    answers = applyAnswer("isee_ordinario", answers, "account_bank_0", "BancoPosta", "it", now);
    expect(answers.account_type_0).toBe("investment");
  });
  it.each([
    [["richiedente"], false],
    [["richiedente", "coniuge"], false],
    [["richiedente", "figlio"], true],
    [["richiedente", "genitore"], true],
    [["richiedente", "altro"], true],
  ] as const)("household %j is asked about a child's parent: %s", (roles, asked) => {
    const members = roles.map((role, index) => ({ id: `p${index}`, role, firstName: "X" }));
    const questions = getQuestions("isee_ordinario", { members }, "it").map((q) => q.id);
    expect(questions.includes("nonresident_parent")).toBe(asked);
  });
  it("a parent answer given before the household stays visible", () => {
    const answers = {
      nonresident_parent: true,
      members: [{ id: "a", role: "richiedente" as const, firstName: "Ada" }],
    };
    expect(getQuestions("isee_ordinario", answers, "it").map((q) => q.id)).toContain(
      "nonresident_parent",
    );
  });
});
