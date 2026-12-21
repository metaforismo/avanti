export {
  CATALOG_VERSION,
  hasAccountCertificate,
  newCaseAnswers,
  practiceYear,
  DEFAULT_PRACTICE_YEAR,
  referenceYearFor,
  catalog,
  getPractice,
  listPractices,
  getQuestions,
  type Answers,
} from "./catalog";
export {
  nextQuestion,
  applyAnswer,
  editAnswer,
  skipQuestion,
  DomainValidationError,
} from "./interview";
export { buildHousehold } from "./household";
export { normalizedName, ownerMatches } from "./owner";
export { extractFacts, CLASSIFICATION_THRESHOLD, type ExtractedFacts } from "./extraction";
export { buildChecklist, genericChecklistTitle } from "./checklist";
export {
  buildDsuSheet,
  formatDsuDate,
  formatDsuAmount,
  operatorLastNameKey,
  type DsuContext,
} from "./dsu-sheet";
export * from "./codice-fiscale";
export { evaluateDossier, isReminderFinding, type DossierInput } from "./evaluation";
export { dossierSummary, timelineLabel } from "./summary";
export {
  requirements,
  requirementText,
  documentTypeLabel,
  isRequirementId,
  readableRequirements,
  samePaper,
  type RequirementId,
} from "./requirements";

export { calendarDate, calendarYear, romeMidnight } from "./calendar";
export * from "./queue-wait";

export { readableAnswer, answeredQuestions } from "./answers";

export { t } from "./i18n";
export { HOUSEHOLD_RELATIONS } from "./extraction-lexicons";

export { assessDocumentReuse, sameMemberIdentity } from "./document-reuse";
export {
  assistantContext,
  heuristicAssistant,
  assistantSafetyIntent,
  citizenAssistantCopy,
  type AssistantContextItem,
} from "./citizen-assistant";
export * from "./copilot";
export * from "./knowledge";
export {
  intakeEmergency,
  intakeViolence,
  localIntakeIntent,
  type IntakeIntent,
} from "./intake-safety";

export { questionEstimate } from "./question-estimate";
export * from "./near-ready";
export * from "./near-ready-metrics";
export { heuristicDossierAsk, type DossierStatement } from "./dossier-ask";

export { renewalPending, renewalQuestion, renewalNotice } from "./renewal";
export * from "./usage";
export * from "./renewal-retention";
export { plural, pluralCategory, type PluralForms } from "./plural";
export { ownerSuffix, requestLabel, splitRequestLabels, withRequestLabels } from "./request-labels";
export {
  checklistStatus,
  documentCounts,
  itemReadiness,
  type DocumentCounts,
  type Readiness,
} from "./readiness";
export {
  documentArchiveName,
  documentArchivePlan,
  fileNamePart,
  MAX_NAME_BYTES,
  type DocumentArchiveEntry,
  type DocumentArchivePlan,
} from "./document-archive";
