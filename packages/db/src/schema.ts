import type {
  AnswerValue,
  CitizenReminderDays,
  CaseStatus,
  CitizenContactRequest,
  DocumentAnalysis,
  DocumentStatus,
  Language,
  Operator,
  PracticeId,
} from "@avanti/contracts";
import { sql } from "drizzle-orm";
import {
  boolean,
  doublePrecision,
  bigint,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";

const instant = (name: string) => timestamp(name, { withTimezone: true, mode: "string" });

export const organizations = pgTable(
  "organizations",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    meteringExcluded: boolean("metering_excluded").notNull().default(false),
    kind: text("kind").$type<"caf" | "patronato" | "studio">().notNull(),
  },
  (t) => [check("organizations_kind_check", sql`${t.kind} in ('caf', 'patronato', 'studio')`)],
);

export const offices = pgTable(
  "offices",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    address: text("address").notNull(),
    city: text("city").notNull(),
    phone: text("phone"),
    openingHours: text("opening_hours"),
    bookingUrl: text("booking_url"),
    citizenNote: text("citizen_note"),
  },
  (t) => [
    unique("offices_id_org_unique").on(t.id, t.organizationId),
    index("offices_org_idx").on(t.organizationId),
  ],
);

export const operators = pgTable(
  "operators",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    email: text("email").notNull().unique(),
    passwordHash: text("password_hash").notNull(),
    role: text("role").$type<Operator["role"]>().notNull(),
    active: boolean("active").notNull().default(true),
    mustChangePassword: boolean("must_change_password").notNull().default(false),
    /** A temporary password only works for a few days: a forgotten one must not stay valid. */
    temporaryPasswordExpiresAt: timestamp("temporary_password_expires_at", {
      withTimezone: true,
      mode: "string",
    }),
    mfaSecret: text("mfa_secret"),
    mfaEnabledAt: instant("mfa_enabled_at"),
    mfaLastUsedStep: bigint("mfa_last_used_step", { mode: "number" }),
    mfaRecoveryHashes: jsonb("mfa_recovery_hashes").$type<string[]>().notNull().default([]),
    lastLoginAt: instant("last_login_at"),
    createdAt: instant("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("operators_id_org_unique").on(t.id, t.organizationId),
    index("operators_org_idx").on(t.organizationId),
    check("operators_role_check", sql`${t.role} in ('admin', 'operator')`),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    operatorId: text("operator_id")
      .notNull()
      .references(() => operators.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    state: text("state")
      .$type<"authenticated" | "mfa_pending" | "mfa_setup">()
      .notNull()
      .default("authenticated"),
    mfaSetupSecret: text("mfa_setup_secret"),
    mfaSetupExpiresAt: instant("mfa_setup_expires_at"),
    expiresAt: instant("expires_at").notNull(),
    createdAt: instant("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("sessions_expires_idx").on(t.expiresAt),
    check("sessions_state_check", sql`${t.state} in ('authenticated', 'mfa_pending', 'mfa_setup')`),
  ],
);

// Independent of cases: retention removes the dossier but preserves only this allowlist.
export const renewalReminders = pgTable(
  "renewal_reminders",
  {
    sourceCaseId: text("source_case_id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    officeId: text("office_id").notNull(),
    familyId: text("family_id").notNull(),
    reference: text("reference").notNull(),
    language: text("language").$type<Language>().notNull(),
    practiceYear: integer("practice_year").notNull(),
    contact: jsonb("contact").$type<Partial<CitizenContactRequest>>().notNull(),
    household: jsonb("household")
      .$type<import("@avanti/contracts").RenewalReminderMember[]>()
      .notNull(),
    consentAt: instant("consent_at").notNull(),
    consentVersion: text("consent_version").notNull(),
    // Only authorizes withdrawal, including after the dossier link has expired.
    withdrawalTokenHash: text("withdrawal_token_hash").notNull().unique(),
    expiresAt: instant("expires_at").notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.officeId, t.organizationId],
      foreignColumns: [offices.id, offices.organizationId],
    }).onDelete("cascade"),
    index("renewal_reminders_campaign_idx").on(t.organizationId, t.practiceYear, t.sourceCaseId),
    index("renewal_reminders_family_idx").on(t.organizationId, t.familyId),
    index("renewal_reminders_expiry_idx").on(t.expiresAt),
    check("renewal_reminders_year_check", sql`${t.practiceYear} between 2020 and 2099`),
    check(
      "renewal_reminders_language_check",
      sql`${t.language} in ('it','en','fr','es','ro','uk','ar','bn')`,
    ),
    check(
      "renewal_reminders_expiry_check",
      sql`${t.expiresAt} <= make_timestamptz(${t.practiceYear} + 1, 4, 1, 0, 0, 0, 'Europe/Rome')`,
    ),
  ],
);

export const cases = pgTable(
  "cases",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    officeId: text("office_id").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    reference: text("reference").notNull(),
    familyId: text("family_id"),
    // Opaque provenance, deliberately without FK: source erasure must not break a renewal.
    renewalSourceId: text("renewal_source_id"),
    renewalYear: integer("renewal_year"),
    renewalHouseholdConfirmedAt: instant("renewal_household_confirmed_at"),
    renewalInvitedAt: instant("renewal_invited_at"),
    renewalContactConsentAt: instant("renewal_contact_consent_at"),
    renewalContactConsentVersion: text("renewal_contact_consent_version"),
    renewalContactRevokedAt: instant("renewal_contact_revoked_at"),
    // Erasure the citizen asked for after sending: the CAF, as controller, decides and answers.
    erasureRequestedAt: instant("erasure_requested_at"),
    language: text("language").$type<Language>().notNull(),
    practiceId: text("practice_id").$type<PracticeId>(),
    status: text("status").$type<CaseStatus>().notNull().default("intake"),
    citizenRequestId: text("citizen_request_id"),
    citizenRequestedAt: instant("citizen_requested_at"),
    citizenRemindersQueued: integer("citizen_reminders_queued").notNull().default(0),
    citizenReminderSentAt: instant("citizen_reminder_sent_at"),
    editingQuestion: text("editing_question"),
    confirmedAnswers: jsonb("confirmed_answers").$type<string[]>().notNull().default([]),
    conversationProposals: jsonb("conversation_proposals")
      .$type<import("@avanti/contracts").Proposal[]>()
      .notNull()
      .default([]),
    conversationEngine: text("conversation_engine")
      .$type<"ai" | "heuristic">()
      .notNull()
      .default("heuristic"),
    answers: jsonb("answers").$type<Record<string, AnswerValue>>().notNull().default({}),
    contact: jsonb("contact").$type<Partial<CitizenContactRequest>>(),
    citizenNote: text("citizen_note"),
    internalNotes: text("internal_notes"),
    assigneeId: text("assignee_id"),
    createdAt: instant("created_at").notNull(),
    updatedAt: instant("updated_at").notNull(),
    // Version of what the citizen delivered, maintained by the cases_content_version trigger:
    // near-ready evaluations judge this, while updated_at stays the concurrency version.
    contentVersion: instant("content_version").notNull().defaultNow(),
    submittedAt: instant("submitted_at"),
    reviewStartedAt: instant("review_started_at"),
    reviewCompletedAt: instant("review_completed_at"),
    closedAt: instant("closed_at"),
    expiresAt: instant("expires_at").notNull(),
    aiAttention: integer("ai_attention"),
    firstSubmissionComplete: boolean("first_submission_complete"),
  },
  (t) => [
    foreignKey({
      columns: [t.officeId, t.organizationId],
      foreignColumns: [offices.id, offices.organizationId],
      name: "cases_office_org_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.assigneeId, t.organizationId],
      foreignColumns: [operators.id, operators.organizationId],
      name: "cases_assignee_org_fk",
    }).onDelete("restrict"),
    unique("cases_id_org_unique").on(t.id, t.organizationId),
    check(
      "cases_language_check",
      sql`${t.language} in ('it', 'en', 'fr', 'es', 'ro', 'uk', 'ar', 'bn')`,
    ),
    check(
      "cases_practice_check",
      sql`${t.practiceId} is null or ${t.practiceId} in ('isee_ordinario', 'isee_universitario', 'modello_730', 'red', 'assegno_unico', 'successione_semplice', 'permesso_soggiorno', 'cittadinanza', 'naspi')`,
    ),
    uniqueIndex("cases_org_reference_unique").on(t.organizationId, t.reference),
    index("cases_org_family_idx").on(t.organizationId, t.familyId),
    uniqueIndex("cases_renewal_source_year_unique").on(
      t.organizationId,
      t.renewalSourceId,
      t.renewalYear,
    ),
    check(
      "cases_renewal_check",
      sql`(${t.renewalSourceId} is null and ${t.renewalYear} is null and ${t.renewalHouseholdConfirmedAt} is null and ${t.renewalInvitedAt} is null) or (${t.renewalSourceId} is not null and ${t.renewalYear} is not null and ${t.practiceId} is not null and ${t.renewalYear} between 2021 and 2100 and ${t.practiceId} = 'isee_ordinario' and ${t.familyId} is not null)`,
    ),
    index("cases_org_status_updated_idx").on(t.organizationId, t.status, t.updatedAt, t.id),
    index("cases_org_status_submitted_idx").on(t.organizationId, t.status, t.submittedAt, t.id),
    index("cases_org_office_created_idx").on(t.organizationId, t.officeId, t.createdAt),
    index("cases_org_assignee_idx").on(t.organizationId, t.assigneeId),
    index("cases_reference_search_idx").using("gin", sql`${t.reference} gin_trgm_ops`),
    index("cases_contact_search_idx").using(
      "gin",
      sql`(coalesce(${t.contact}->>'firstName','') || ' ' || coalesce(${t.contact}->>'lastName','')) gin_trgm_ops`,
    ),
    index("cases_org_updated_idx").on(t.organizationId, t.updatedAt, t.id),
    index("cases_org_office_updated_idx").on(t.organizationId, t.officeId, t.updatedAt, t.id),
    index("cases_org_practice_updated_idx").on(t.organizationId, t.practiceId, t.updatedAt, t.id),
    index("cases_org_assignee_updated_idx").on(t.organizationId, t.assigneeId, t.updatedAt, t.id),
    index("cases_org_created_idx").on(t.organizationId, t.createdAt),
    index("cases_org_submitted_idx").on(t.organizationId, t.submittedAt),
    index("cases_org_office_submitted_idx").on(t.organizationId, t.officeId, t.submittedAt),
    index("cases_expires_idx").on(t.expiresAt),
    index("cases_citizen_reminders_idx")
      .on(t.citizenRequestedAt, t.id)
      .where(sql`${t.status} = 'needs_citizen' and ${t.citizenRequestId} is not null`),
    check("cases_reminders_check", sql`${t.citizenRemindersQueued} between 0 and 2`),
    check(
      "cases_status_check",
      sql`${t.status} in ('intake','submitted','in_review','needs_citizen','ready','closed')`,
    ),
  ],
);

export const checklistReviews = pgTable(
  "checklist_reviews",
  {
    caseId: text("case_id")
      .notNull()
      .references(() => cases.id, { onDelete: "cascade" }),
    itemId: text("item_id").notNull(),
    decision: text("decision").$type<"verified" | "rejected" | "waived">().notNull(),
    note: text("note"),
    operatorId: text("operator_id").references(() => operators.id, { onDelete: "set null" }),
    reviewedAt: instant("reviewed_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.caseId, t.itemId] }),
    check(
      "checklist_reviews_decision_check",
      sql`${t.decision} in ('verified', 'rejected', 'waived')`,
    ),
  ],
);

export const documents = pgTable(
  "documents",
  {
    id: text("id").primaryKey(),
    caseId: text("case_id")
      .notNull()
      .references(() => cases.id, { onDelete: "cascade" }),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    pages: integer("pages"),
    storageKey: text("storage_key").notNull(),
    sha256: text("sha256").notNull(),
    uploadedAt: instant("uploaded_at").notNull(),
    checklistItemId: text("checklist_item_id"),
    memberId: text("member_id"),
    status: text("status").$type<DocumentStatus>().notNull(),
    analysis: jsonb("analysis").$type<DocumentAnalysis>(),
    reusedFromYear: integer("reused_from_year"),
    reusedMember: jsonb("reused_member").$type<import("@avanti/contracts").Member>(),
    citizenVisible: boolean("citizen_visible").notNull().default(true),
    citizenKeptAt: instant("citizen_kept_at"),
    /** When the desk rejected the item this file was for: it never goes back into the archive. */
    rejectedAt: instant("rejected_at"),
    /** The operator who added it at the desk; null when the citizen sent it. No FK, as for
     * the audit's actor: losing the account must not turn the file into the citizen's. */
    uploadedByOperatorId: text("uploaded_by_operator_id"),
    analysisLeaseToken: text("analysis_lease_token"),
    analysisLeaseUntil: instant("analysis_lease_until"),
  },
  (t) => [
    index("documents_storage_key_idx").on(t.storageKey),
    index("documents_case_idx").on(t.caseId, t.uploadedAt),
    index("documents_processing_idx")
      .on(t.uploadedAt, t.id)
      .where(sql`${t.status} = 'processing'`),
    index("documents_case_sha_idx").on(t.caseId, t.sha256),
    check("documents_status_check", sql`${t.status} in ('processing', 'analyzed', 'failed')`),
    check("documents_size_check", sql`${t.sizeBytes} >= 0`),
    check("documents_pages_check", sql`${t.pages} is null or ${t.pages} > 0`),
  ],
);

/**
 * What an answer said before a correction. The values are the citizen's data: they live with the
 * case and go with it, while `events` only records that a correction happened.
 */
export const answerChanges = pgTable(
  "answer_changes",
  {
    /** The event of the timeline these lines belong to. */
    eventId: text("event_id").notNull(),
    caseId: text("case_id")
      .notNull()
      .references(() => cases.id, { onDelete: "cascade" }),
    questionId: text("question_id").notNull(),
    question: text("question").notNull(),
    previous: text("previous"),
    next: text("next"),
    position: integer("position").notNull(),
    at: instant("at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.eventId, t.questionId] }),
    index("answer_changes_case_idx").on(t.caseId, t.at),
  ],
);

export const messages = pgTable(
  "messages",
  {
    id: text("id").primaryKey(),
    caseId: text("case_id")
      .notNull()
      .references(() => cases.id, { onDelete: "cascade" }),
    role: text("role").$type<"citizen" | "assistant" | "operator" | "system">().notNull(),
    text: text("text").notNull(),
    kind: text("kind")
      .$type<
        | import("@avanti/contracts").ConversationTurn["kind"]
        | "citizen_assistant"
        | "citizen_question"
      >()
      .notNull()
      .default("message"),
    questionId: text("question_id"),
    assistantMetadata:
      jsonb("assistant_metadata").$type<
        Pick<import("@avanti/contracts").AssistantTurn, "intent" | "action" | "sources">
      >(),
    originalText: text("original_text"),
    operatorReadAt: instant("operator_read_at"),
    createdAt: instant("created_at").notNull(),
  },
  (t) => [
    index("messages_case_time_idx").on(t.caseId, t.createdAt),
    check("messages_role_check", sql`${t.role} in ('citizen', 'assistant', 'operator', 'system')`),
  ],
);

export type EventMetadata = Record<string, number | boolean | null>;
export const events = pgTable(
  "events",
  {
    id: text("id").primaryKey(),
    caseId: text("case_id").references(() => cases.id, { onDelete: "restrict" }),
    // No FK: the erasure audit survives the removal of the case and its personal data.
    deletedCaseId: text("deleted_case_id"),
    officeId: text("office_id"),
    caseReference: text("case_reference"),
    subjectOperatorId: text("subject_operator_id"),
    organizationId: text("organization_id").references(() => organizations.id, {
      onDelete: "cascade",
    }),
    actor: text("actor").$type<"citizen" | "operator" | "system" | "ai">().notNull(),
    actorId: text("actor_id"),
    type: text("type").notNull(),
    at: instant("at").notNull(),
    metadata: jsonb("metadata").$type<EventMetadata>().notNull().default({}),
  },
  (t) => [
    foreignKey({
      columns: [t.caseId, t.organizationId],
      foreignColumns: [cases.id, cases.organizationId],
      name: "events_case_org_fk",
    }).onDelete("restrict"),
    check(
      "events_scope_check",
      sql`${t.organizationId} is not null or (${t.type} = 'auth.login_failed' and ${t.actor} = 'system' and ${t.actorId} is null and ${t.subjectOperatorId} is null and ${t.caseId} is null and ${t.deletedCaseId} is null and ${t.caseReference} is null)`,
    ),
    check("events_actor_check", sql`${t.actor} in ('citizen', 'operator', 'system', 'ai')`),
    check(
      "events_metadata_check",
      sql`jsonb_typeof(${t.metadata}) = 'object' and not jsonb_path_exists(${t.metadata}, '$.* ? (@.type() != "number" && @.type() != "boolean" && @.type() != "null")')`,
    ),
    index("events_case_type_time_idx").on(t.caseId, t.type, t.at),
    index("events_case_time_idx").on(t.caseId, t.at),
    index("events_org_type_time_idx").on(t.organizationId, t.type, t.at),
    index("events_org_time_id_idx").on(t.organizationId, t.at, t.id),
    index("events_at_id_idx").on(t.at, t.id),
    index("events_org_reference_time_idx").on(t.organizationId, t.caseReference, t.at, t.id),
    index("events_org_actor_time_idx").on(t.organizationId, t.actorId, t.at, t.id),
    index("events_org_subject_time_idx").on(t.organizationId, t.subjectOperatorId, t.at, t.id),
  ],
);

export const leads = pgTable("leads", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  organization: text("organization").notNull(),
  role: text("role"),
  email: text("email").notNull(),
  phone: text("phone"),
  offices: integer("offices"),
  message: text("message"),
  privacyAcceptedAt: instant("privacy_accepted_at").notNull(),
  createdAt: instant("created_at").notNull(),
});

export const settings = pgTable(
  "settings",
  {
    organizationId: text("organization_id")
      .primaryKey()
      .references(() => organizations.id, { onDelete: "cascade" }),
    nearReadyMode: text("near_ready_mode")
      .$type<import("@avanti/contracts").NearReadyMode>()
      .notNull()
      .default("shadow"),
    nearReadyCriticalThreshold: doublePrecision("near_ready_critical_threshold")
      .notNull()
      .default(0.98),
    nearReadyOtherThreshold: doublePrecision("near_ready_other_threshold").notNull().default(0.95),
    nearReadySuspendedAt: instant("near_ready_suspended_at"),
    mfaRequired: boolean("mfa_required").notNull().default(false),
    baselineMinutesPerCase: integer("baseline_minutes_per_case"),
    aiCopilot: boolean("ai_copilot").notNull().default(true),
    aiCitizenAssistant: boolean("ai_citizen_assistant").notNull().default(true),
    aiMonthlyBudgetEur: doublePrecision("ai_monthly_budget_eur"),
    monthlyDeliveryCap: integer("monthly_delivery_cap"),
    retentionDays: integer("retention_days").notNull().default(180),
    linkDays: integer("link_days").notNull().default(60),
    notifyCitizenReady: boolean("notify_citizen_ready").notNull().default(false),
    notifyCitizenSubmission: boolean("notify_citizen_submission").notNull().default(false),
    notifyCitizenRenewals: boolean("notify_citizen_renewals").notNull().default(false),
    notifyOperatorDigest: boolean("notify_operator_digest").notNull().default(false),
    notifyCitizenReminders: boolean("notify_citizen_reminders").notNull().default(false),
    citizenReminderDays: jsonb("citizen_reminder_days")
      .$type<CitizenReminderDays>()
      .notNull()
      .default([3, 4]),
    lastDigestDate: text("last_digest_date"),
    pilotTimings: boolean("pilot_timings").notNull().default(false),
  },
  (t) => [
    check(
      "settings_reminder_days_check",
      sql`jsonb_typeof(${t.citizenReminderDays}) = 'array'
      and jsonb_array_length(${t.citizenReminderDays}) between 1 and 2
      and not jsonb_path_exists(${t.citizenReminderDays}, '$[*] ? (@.type() != "number" || @ < 1 || @ > 30 || @ != @.floor())')`,
    ),
    check(
      "settings_delivery_cap_check",
      sql`${t.monthlyDeliveryCap} is null or ${t.monthlyDeliveryCap} > 0`,
    ),
    check(
      "settings_ai_budget_check",
      sql`${t.aiMonthlyBudgetEur} is null or (${t.aiMonthlyBudgetEur} >= 0 and ${t.aiMonthlyBudgetEur} <= 100000)`,
    ),
    check("settings_near_ready_mode_check", sql`${t.nearReadyMode} in ('off','shadow','visible')`),
    check(
      "settings_near_ready_threshold_check",
      sql`${t.nearReadyCriticalThreshold} between 0 and 1 and ${t.nearReadyOtherThreshold} between 0 and 1`,
    ),
    check("settings_days_check", sql`${t.retentionDays} > 0 and ${t.linkDays} > 0`),
    check(
      "settings_baseline_check",
      sql`${t.baselineMinutesPerCase} is null or ${t.baselineMinutesPerCase} > 0`,
    ),
  ],
);

export const rateLimits = pgTable(
  "rate_limits",
  {
    key: text("key").primaryKey(),
    count: integer("count").notNull(),
    resetAt: instant("reset_at").notNull(),
  },
  (t) => [
    index("rate_limits_reset_idx").on(t.resetAt),
    check("rate_limits_count_check", sql`${t.count} > 0`),
  ],
);

export const referenceCounters = pgTable(
  "reference_counters",
  {
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    year: integer("year").notNull(),
    value: integer("value").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.organizationId, t.year] }),
    check("reference_counters_value_check", sql`${t.value} > 0`),
  ],
);

export const storageDeletions = pgTable("storage_deletions", {
  id: text("id").primaryKey(),
  caseId: text("case_id").notNull(),
  storageKey: text("storage_key").notNull(),
  createdAt: instant("created_at").notNull(),
  attempts: integer("attempts").notNull().default(0),
  nextAttemptAt: instant("next_attempt_at").notNull(),
});

export type NotificationKind =
  | "pilot_lead"
  | "citizen_request"
  | "citizen_ready"
  | "citizen_submission"
  | "citizen_renewal"
  | "citizen_reminder"
  | "operator_digest"
  | "usage_quota";
export const notifications = pgTable(
  "notifications",
  {
    id: text("id").primaryKey(),
    dedupeKey: text("dedupe_key").notNull().unique(),
    kind: text("kind").$type<NotificationKind>().notNull(),
    language: text("language").$type<Language>().notNull(),
    organizationId: text("organization_id").references(() => organizations.id, {
      onDelete: "cascade",
    }),
    caseId: text("case_id").references(() => cases.id, { onDelete: "cascade" }),
    citizenRequestId: text("citizen_request_id"),
    citizenLinkHash: text("citizen_link_hash"),
    reminderNumber: integer("reminder_number"),
    leadId: text("lead_id").references(() => leads.id, { onDelete: "cascade" }),
    operatorId: text("operator_id").references(() => operators.id, { onDelete: "cascade" }),
    // AES-GCM envelope contains only recipient, sender and the rendered minimal email.
    envelope: text("envelope"),
    state: text("state")
      .$type<"pending" | "sending" | "sent" | "simulated" | "failed" | "cancelled">()
      .notNull()
      .default("pending"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: instant("next_attempt_at").notNull(),
    firstAttemptAt: instant("first_attempt_at"),
    leaseToken: text("lease_token"),
    lastError: text("last_error"),
    createdAt: instant("created_at").notNull(),
    completedAt: instant("completed_at"),
  },
  (t) => [
    index("notifications_due_idx")
      .on(t.nextAttemptAt, t.id)
      .where(sql`${t.state} = 'pending' or ${t.state} = 'sending'`),
    index("notifications_case_idx").on(t.caseId),
    index("notifications_completed_idx").on(t.completedAt),
    check(
      "notifications_kind_check",
      sql`${t.kind} in ('pilot_lead', 'citizen_request', 'citizen_ready', 'citizen_submission', 'citizen_reminder', 'citizen_renewal', 'operator_digest', 'usage_quota')`,
    ),
    check(
      "notifications_renewal_check",
      sql`${t.kind} <> 'citizen_renewal' or (${t.citizenLinkHash} is not null and ${t.caseId} is not null and ${t.organizationId} is not null)`,
    ),
    check(
      "notifications_reminder_check",
      sql`${t.kind} <> 'citizen_reminder' or
      (${t.citizenRequestId} is not null and ${t.reminderNumber} is not null
       and ${t.reminderNumber} between 1 and 2 and ${t.caseId} is not null and ${t.organizationId} is not null)`,
    ),
    check(
      "notifications_language_check",
      sql`${t.language} in ('it', 'en', 'fr', 'es', 'ro', 'uk', 'ar', 'bn')`,
    ),
    check(
      "notifications_state_check",
      sql`${t.state} in ('pending', 'sending', 'sent', 'simulated', 'failed', 'cancelled')`,
    ),
    check("notifications_attempts_check", sql`${t.attempts} between 0 and 5`),
    foreignKey({
      columns: [t.caseId, t.organizationId],
      foreignColumns: [cases.id, cases.organizationId],
      name: "notifications_case_org_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [t.operatorId, t.organizationId],
      foreignColumns: [operators.id, operators.organizationId],
      name: "notifications_operator_org_fk",
    }).onDelete("cascade"),
  ],
);

export const systemJobs = pgTable(
  "system_jobs",
  {
    kind: text("kind").$type<"maintenance" | "retention">().primaryKey(),
    runId: text("run_id").notNull(),
    startedAt: instant("started_at").notNull(),
    finishedAt: instant("finished_at"),
    outcome: text("outcome").$type<"running" | "ok" | "failed">().notNull(),
  },
  (t) => [
    check("system_jobs_kind_check", sql`${t.kind} in ('maintenance','retention')`),
    check("system_jobs_outcome_check", sql`${t.outcome} in ('running','ok','failed')`),
  ],
);

export const operationalCounters = pgTable(
  "operational_counters",
  {
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    hour: instant("hour").notNull(),
    metric: text("metric")
      .$type<"ai_success" | "ai_fallback" | "ai_error" | "api_error">()
      .notNull(),
    count: integer("count").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.organizationId, t.hour, t.metric] }),
    index("operational_counters_hour_idx").on(t.hour),
    check(
      "operational_counters_metric_check",
      sql`${t.metric} in ('ai_success','ai_fallback','ai_error','api_error')`,
    ),
    check("operational_counters_count_check", sql`${t.count} > 0`),
  ],
);

export const quickReplies = pgTable(
  "quick_replies",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    text: text("text").notNull(),
    position: integer("position").notNull(),
  },
  (t) => [
    unique("quick_replies_org_position_unique").on(t.organizationId, t.position),
    check("quick_replies_position_check", sql`${t.position} between 0 and 49`),
    check(
      "quick_replies_text_check",
      sql`length(trim(${t.title})) between 1 and 80 and length(trim(${t.text})) between 1 and 1000`,
    ),
  ],
);

export const aiUsage = pgTable(
  "ai_usage",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    officeId: text("office_id"),
    task: text("task").notNull(),
    version: text("version").notNull(),
    model: text("model"),
    engine: text("engine").$type<"ai" | "heuristic">().notNull(),
    outcome: text("outcome").notNull(),
    latencyMs: integer("latency_ms").notNull().default(0),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    costEstimateEur: doublePrecision("cost_estimate_eur").notNull().default(0),
    reservedEur: doublePrecision("reserved_eur").notNull().default(0),
    manipulationAttempts: integer("manipulation_attempts").notNull().default(0),
    attempts: integer("attempts").notNull().default(0),
    day: text("day").notNull(),
  },
  (t) => [
    index("ai_usage_org_day_idx").on(t.organizationId, t.day),
    check(
      "ai_usage_nonnegative",
      sql`${t.costEstimateEur} >= 0 and ${t.reservedEur} >= 0 and ${t.inputTokens} >= 0 and ${t.outputTokens} >= 0`,
    ),
    check("ai_usage_engine", sql`${t.engine} in ('ai', 'heuristic')`),
  ],
);

export const copilotCache = pgTable(
  "copilot_cache",
  {
    caseId: text("case_id")
      .notNull()
      .references(() => cases.id, { onDelete: "cascade" }),
    caseVersion: instant("case_version").notNull(),
    task: text("task").notNull(),
    payload: jsonb("payload").$type<unknown>(),
    leaseToken: text("lease_token").notNull(),
    leaseUntil: instant("lease_until").notNull(),
  },
  (t) => [primaryKey({ columns: [t.caseId, t.caseVersion, t.task] })],
);

export const prefillDecisions = pgTable(
  "prefill_decisions",
  {
    caseId: text("case_id")
      .notNull()
      .references(() => cases.id, { onDelete: "cascade" }),
    fieldId: text("field_id").notNull(),
    field: jsonb("field").$type<import("@avanti/contracts").DsuPrefillField>().notNull(),
    documentHash: text("document_hash").notNull(),
    decision: text("decision").$type<"accepted" | "rejected">().notNull(),
    operatorId: text("operator_id").notNull(),
    decidedAt: instant("decided_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.caseId, t.fieldId] }),
    check("prefill_decision_check", sql`${t.decision} in ('accepted','rejected')`),
  ],
);

export const dossierChatTurns = pgTable(
  "dossier_chat_turns",
  {
    id: text("id").primaryKey(),
    caseId: text("case_id")
      .notNull()
      .references(() => cases.id, { onDelete: "cascade" }),
    operatorId: text("operator_id")
      .notNull()
      .references(() => operators.id, { onDelete: "cascade" }),
    question: text("question").notNull(),
    response: jsonb("response").$type<import("@avanti/contracts").DossierAskResponse>().notNull(),
    createdAt: instant("created_at").notNull(),
    caseVersion: instant("case_version").notNull(),
  },
  (t) => [index("dossier_chat_scope_time_idx").on(t.caseId, t.operatorId, t.createdAt, t.id)],
);

// No extracted values or free text in snapshots/events; references follow case retention.
export type NearReadySnapshot = {
  rulesVersion: string;
  catalogVersion: string;
  schemaVersion: string;
  configurationKey: string;
  validUntil: string;
  conditions: Record<string, boolean>;
  criticalThreshold: number;
  otherThreshold: number;
  fields: import("@avanti/contracts").NearReadyField[];
  exclusions: import("@avanti/contracts").NearReadyReason[];
  tasks: {
    task: string;
    version: string;
    model: string | null;
    engine: "ai" | "heuristic";
    fallbackReason: string | null;
    latencyMs: number;
    inputTokens: number;
    outputTokens: number;
    costEstimate: number;
    attempts: number;
  }[];
  durationMs: number;
};
export const nearReadyEvaluations = pgTable(
  "near_ready_evaluations",
  {
    id: text("id").primaryKey(),
    caseId: text("case_id")
      .notNull()
      .references(() => cases.id, { onDelete: "cascade" }),
    caseVersion: instant("case_version").notNull(),
    currentVersion: instant("current_version").notNull(),
    checkedAt: instant("checked_at").notNull(),
    eligible: boolean("eligible").notNull(),
    mode: text("mode").$type<import("@avanti/contracts").NearReadyMode>().notNull(),
    state: text("state").$type<import("@avanti/contracts").NearReady["state"]>().notNull(),
    language: text("language").$type<Language>().notNull(),
    reading: text("reading")
      .$type<"ai" | "manual" | "mixed" | "heuristic" | "unavailable">()
      .notNull(),
    snapshot: jsonb("snapshot").$type<NearReadySnapshot>().notNull(),
    // Protected application note, deliberately excluded from audit and telemetry.
    dismissalNote: text("dismissal_note"),
  },
  (t) => [
    unique("near_ready_case_version_unique").on(t.caseId, t.caseVersion),
    index("near_ready_case_time_idx").on(t.caseId, t.checkedAt),
    check(
      "near_ready_state_check",
      sql`${t.state} in ('suggested','not_eligible','withdrawn','accepted','dismissed','shadow')`,
    ),
    check("near_ready_mode_check", sql`${t.mode} in ('off','shadow','visible')`),
  ],
);
export const nearReadyEvents = pgTable(
  "near_ready_events",
  {
    id: text("id").primaryKey(),
    evaluationId: text("evaluation_id")
      .notNull()
      .references(() => nearReadyEvaluations.id, { onDelete: "cascade" }),
    action: text("action")
      .$type<
        | "evaluated"
        | "proposed"
        | "withdrawn"
        | "viewed"
        | "accepted"
        | "dismissed"
        | "blind_review"
        | "final_decision"
        | "critical_error"
      >()
      .notNull(),
    actor: text("actor").$type<"operator" | "system">().notNull(),
    actorId: text("actor_id"),
    at: instant("at").notNull(),
    caseVersion: instant("case_version").notNull(),
    reason: text("reason").$type<
      | "identity"
      | "household"
      | "document_match"
      | "year"
      | "amount"
      | "other"
      | "identity"
      | "household"
      | "year"
      | "missing_document"
      | "integration_requested"
    >(),
    ready: boolean("ready"),
    durationMinutes: doublePrecision("duration_minutes"),
  },
  (t) => [
    index("near_ready_events_eval_idx").on(t.evaluationId, t.at),
    check(
      "near_ready_action_check",
      sql`${t.action} in ('evaluated','proposed','withdrawn','viewed','accepted','dismissed','blind_review','final_decision','critical_error')`,
    ),
    check(
      "near_ready_reason_check",
      sql`${t.reason} is null or ${t.reason} in ('identity','household','document_match','year','amount','other','missing_document','integration_requested')`,
    ),
  ],
);
// Replays a write whose response was lost. Only references to what the first attempt stored
// (ids, flags): the request text is never copied, and rows follow the case on erasure.
export const idempotencyKeys = pgTable(
  "idempotency_keys",
  {
    caseId: text("case_id")
      .notNull()
      .references(() => cases.id, { onDelete: "cascade" }),
    /** "citizen" or the operator id: a key never replays another person's result. */
    actor: text("actor").notNull(),
    key: text("key").notNull(),
    route: text("route").notNull(),
    fingerprint: text("fingerprint").notNull(),
    result: jsonb("result").$type<Record<string, string | null>>().notNull(),
    createdAt: instant("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.caseId, t.actor, t.key] }),
    index("idempotency_keys_created_idx").on(t.createdAt),
  ],
);

export const nearReadyBlindReviews = pgTable(
  "near_ready_blind_reviews",
  {
    caseId: text("case_id")
      .notNull()
      .references(() => cases.id, { onDelete: "cascade" }),
    caseVersion: instant("case_version").notNull(),
    operatorId: text("operator_id")
      .notNull()
      .references(() => operators.id, { onDelete: "cascade" }),
    ready: boolean("ready").notNull(),
    reason: text("reason")
      .$type<"identity" | "household" | "document_match" | "year" | "amount" | "other">()
      .notNull(),
    at: instant("at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.caseId, t.caseVersion, t.operatorId] })],
);

// Empty officeId is the organization total; no case FK or citizen identifier survives here.
export const commercialUsage = pgTable(
  "commercial_usage",
  {
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    officeId: text("office_id").notNull(),
    month: text("month").notNull(),
    started: integer("started").notNull().default(0),
    delivered: integer("delivered").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.organizationId, t.month, t.officeId] }),
    check("commercial_usage_counts_check", sql`${t.started} >= 0 and ${t.delivered} >= 0`),
    check("commercial_usage_month_check", sql`${t.month} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
  ],
);

// Independent of the expiring outbox: retry/cleanup cannot emit a threshold twice.
export const usageQuotaAlerts = pgTable(
  "usage_quota_alerts",
  {
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    month: text("month").notNull(),
    threshold: integer("threshold").notNull(),
    cap: integer("cap").notNull(),
    delivered: integer("delivered").notNull(),
    at: instant("at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.organizationId, t.month, t.threshold] }),
    check("usage_quota_threshold_check", sql`${t.threshold} in (70,90,100)`),
  ],
);

/**
 * The pilot's register of work times. On purpose it holds no operator, no instant and no day (a
 * week at most), so it cannot become a per-person record of work: see
 * docs/research/tempi-lavoro.md. `caseId` lets a reopened case add to its own time; it is
 * emptied when the case is erased, and what is left says nothing about a citizen.
 */
export const pilotTimings = pgTable(
  "pilot_timings",
  {
    id: text("id").primaryKey(),
    /** Order of arrival without a timestamp, to list the latest rows first. */
    seq: bigint("seq", { mode: "number" }).generatedAlwaysAsIdentity(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    officeId: text("office_id").notNull(),
    path: text("path").$type<import("@avanti/contracts").PilotTimingPath>().notNull(),
    practiceId: text("practice_id").$type<PracticeId>(),
    caseId: text("case_id")
      .unique()
      .references(() => cases.id, { onDelete: "set null" }),
    seconds: integer("seconds"),
    source: text("source").$type<import("@avanti/contracts").PilotTimingSource>(),
    completeAtFirst: boolean("complete_at_first"),
    missing: jsonb("missing")
      .$type<import("@avanti/contracts").UsualCase["missing"]>()
      .notNull()
      .default([]),
    /** Null while the case is open: only finished rows reach the report. */
    outcome: text("outcome").$type<"worked" | "interrupted">(),
    /** Monday of the week the case was closed. */
    week: date("week", { mode: "string" }),
    code: text("code"),
  },
  (t) => [
    foreignKey({
      columns: [t.officeId, t.organizationId],
      foreignColumns: [offices.id, offices.organizationId],
      name: "pilot_timings_office_org_fk",
    }).onDelete("cascade"),
    index("pilot_timings_org_week_idx").on(t.organizationId, t.week),
    check("pilot_timings_path_check", sql`${t.path} in ('avanti', 'abituale')`),
    check("pilot_timings_source_check", sql`${t.source} in ('timer', 'manual')`),
    check(
      "pilot_timings_practice_check",
      sql`${t.practiceId} in ('isee_ordinario', 'isee_universitario', 'modello_730', 'red', 'assegno_unico', 'successione_semplice', 'permesso_soggiorno', 'cittadinanza', 'naspi')`,
    ),
    check(
      "pilot_timings_seconds_check",
      sql`${t.seconds} between 1 and 36000 and (${t.seconds} is null) = (${t.source} is null)`,
    ),
    check(
      "pilot_timings_outcome_check",
      sql`${t.outcome} in ('worked', 'interrupted') and (${t.outcome} is null) = (${t.week} is null)`,
    ),
    check("pilot_timings_week_check", sql`extract(isodow from ${t.week}) = 1`),
    check(
      "pilot_timings_missing_check",
      sql`jsonb_typeof(${t.missing}) = 'array' and (${t.missing} = '[]'::jsonb or ${t.completeAtFirst} is false)`,
    ),
    check(
      "pilot_timings_usual_check",
      sql`${t.path} = 'avanti' and ${t.code} is null or ${t.path} = 'abituale' and ${t.caseId} is null and ${t.practiceId} is not null and ${t.seconds} is not null and ${t.outcome} is not null and ${t.outcome} = 'worked'`,
    ),
    // The last gate against a name or a fiscal code in the only typed field.
    check("pilot_timings_code_check", sql`${t.code} ~ '^[A-Z]{0,2}-?[0-9]{1,4}$'`),
  ],
);
