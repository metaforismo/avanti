import {
  AnswerValue,
  MemberInput,
  type Language,
  type PracticeId,
  type Question,
} from "@avanti/contracts";
import { NOBODY, catalog, getQuestions, questionDefinitions, type Answers } from "./catalog";
import { obviousAccountType } from "./extraction";
import { t } from "./i18n";
import { buildHousehold, knownHouseholdRoles } from "./household";
import { normalizedName } from "./owner";
import { renewalPending } from "./renewal";
import { calendarDate, calendarYear } from "./calendar";

export class DomainValidationError extends Error {
  readonly code = "bad_request";
  constructor(
    readonly questionId: string,
    message: string,
  ) {
    super(message);
    this.name = "DomainValidationError";
  }
}

export function nextQuestion(
  practiceId: PracticeId,
  answers: Answers,
  language: Language,
): Question | null {
  return (
    getQuestions(practiceId, answers, language).find(
      (question) => renewalPending(answers) || !Object.hasOwn(answers, question.id),
    ) ?? null
  );
}

export function applyAnswer(
  practiceId: PracticeId,
  answers: Answers,
  questionId: string,
  input: unknown,
  language: Language,
  now: Date,
): Answers {
  if (catalog[practiceId].availability === "coming_soon")
    throw new DomainValidationError(questionId, t(language, "unavailable"));
  const definition = getQuestions(practiceId, answers, language).find(
    (question) => question.id === questionId,
  );
  const parsed = AnswerValue.safeParse(input);
  if (!definition || !parsed.success)
    throw new DomainValidationError(questionId, t(language, "invalid"));
  let value = parsed.data;
  const options = new Set(definition.options?.map((option) => option.value));
  let valid = false;
  switch (definition.kind) {
    case "yes_no":
      valid = typeof value === "boolean";
      break;
    case "number":
      if (
        questionId === "household_count" &&
        typeof value === "number" &&
        Number.isInteger(value) &&
        value >= 1 &&
        value < (definition.min ?? 1)
      ) {
        const roles = knownHouseholdRoles(answers);
        throw new DomainValidationError(
          questionId,
          t(
            language,
            roles.length === 2 && roles.includes("coniuge")
              ? "householdSpouseMinimum"
              : "householdMinimum",
            { min: definition.min ?? 1 },
          ),
        );
      }
      valid =
        typeof value === "number" &&
        Number.isFinite(value) &&
        Number.isInteger(value) &&
        value >= (definition.min ?? -Infinity) &&
        value <= (definition.max ?? Infinity);
      break;
    case "text":
      if (typeof value === "string") value = value.trim();
      valid =
        typeof value === "string" &&
        value.length >= (definition.required ? (definition.min ?? 1) : 0) &&
        value.length <= (definition.max ?? 2000);
      break;
    case "single_choice":
      valid = typeof value === "string" && options.has(value);
      break;
    case "multi_choice":
      valid =
        Array.isArray(value) &&
        value.every((entry) => typeof entry === "string" && options.has(entry)) &&
        new Set<unknown>(value).size === value.length &&
        value.length >= (definition.min ?? (definition.required ? 1 : 0)) &&
        value.length <= (definition.max ?? 50) &&
        // «Nessuno» excludes every person.
        (!value.some((entry) => entry === NOBODY) || value.length === 1);
      break;
    case "date":
      valid = typeof value === "string" && validDate(value);
      break;
    case "members": {
      if (!Array.isArray(value)) break;
      const members = value.map((member) => MemberInput.safeParse(member));
      if (members.some((member) => !member.success)) break;
      const data = members.flatMap((member) => (member.success ? [member.data] : []));
      const identities = data.map((member) =>
        [
          member.role,
          normalizedName(member.firstName),
          normalizedName(member.lastName ?? ""),
          member.birthYear ?? "",
        ].join("|"),
      );
      valid =
        data.length >= (definition.min ?? 1) &&
        data.length <= (definition.max ?? 20) &&
        data.filter((member) => member.role === "richiedente").length === 1 &&
        data.every(
          (member) =>
            (member.birthYear === undefined || member.birthYear <= calendarYear(now)) &&
            (!member.birthDate || member.birthDate <= calendarDate(now)) &&
            (!member.birthDate ||
              !member.birthYear ||
              Number(member.birthDate.slice(0, 4)) === member.birthYear),
        ) &&
        new Set(data.map((member, index) => member.id ?? identities[index])).size === data.length;
      value = data;
      break;
    }
  }
  if (!valid) throw new DomainValidationError(questionId, t(language, "invalid"));
  const changed =
    Object.hasOwn(answers, questionId) &&
    JSON.stringify(answers[questionId]) !== JSON.stringify(value);
  const typeIndex = /^account_bank_(\d+)$/.exec(questionId)?.[1];
  const derived: Answers =
    questionId === "income_members" && Array.isArray(value)
      ? Object.fromEntries(
          buildHousehold(answers).map((member) => [
            `income_present_${member.id}`,
            (value as string[]).includes(member.id),
          ]),
        )
      : typeIndex !== undefined &&
          typeof value === "string" &&
          !Object.hasOwn(answers, `account_type_${typeIndex}`) &&
          obviousAccountType(value)
        ? { [`account_type_${typeIndex}`]: obviousAccountType(value)! }
        : {};
  return {
    ...(changed && questionId !== "members"
      ? editAnswer(practiceId, answers, questionId)
      : answers),
    ...derived,
    [questionId]: value,
    ...(questionId === "members" && renewalPending(answers)
      ? { renewal_household_confirmed: true }
      : {}),
    // The declared count only suggests rows; the confirmed list is authoritative.
    ...(definition.kind === "members" && Array.isArray(value)
      ? {
          household_count: value.length,
          household_roles: value.map((member) => MemberInput.parse(member).role),
          household_relations: [],
        }
      : {}),
  };
}

export function editAnswer(practiceId: PracticeId, answers: Answers, questionId: string): Answers {
  // Dependencies come from the old answer graph so hidden children are removed too.
  const graph = questionDefinitions(practiceId, answers, "it");
  if (!graph.some((definition) => definition.question.id === questionId))
    throw new DomainValidationError(questionId, t("it", "invalid"));
  const invalidated = new Set([questionId]);
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const definition of graph) {
      if (
        definition.dependsOn.some((dependency) => invalidated.has(dependency)) &&
        !invalidated.has(definition.question.id)
      ) {
        invalidated.add(definition.question.id);
        expanded = true;
      }
    }
  }
  return Object.fromEntries(
    Object.entries(answers).filter(
      ([id]) =>
        !invalidated.has(id) &&
        // Each person's answer came from the household one: asked again, it is answered again.
        !(invalidated.has("income_members") && id.startsWith("income_present_")),
    ),
  );
}

export function skipQuestion(
  practiceId: PracticeId,
  answers: Answers,
  questionId: string,
  language: Language,
): Answers {
  const definition = getQuestions(practiceId, answers, language).find(
    (question) => question.id === questionId,
  );
  if (!definition || definition.required)
    throw new DomainValidationError(questionId, t(language, "required"));
  return { ...editAnswer(practiceId, answers, questionId), [questionId]: "" };
}

export function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
