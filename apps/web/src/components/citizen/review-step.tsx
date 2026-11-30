"use client";

import { AlertTriangle, FileText, FolderCheck, Pencil, Users, type LucideIcon } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, Input, Textarea } from "@/components/ui/field";
import { documentsProgress, format, plural } from "@/lib/citizen/messages-core";
import { documentCountsOf, STEP_TITLE_ID, stillToDo } from "@/lib/citizen/view";
import { CONTACT_MAX } from "@/lib/citizen/limits";
import { isEmail } from "@/lib/validation";
import { ActionErrorNotice } from "./action-error";
import { Bidi } from "./bidi";
import { ItemLabel } from "./item-label";
import type { ContactDraft, StepProps } from "./citizen-app";
import { rise } from "./motion";

type Errors = Partial<
  Record<"firstName" | "lastName" | "phone" | "contact" | "email" | "confirmed", string>
>;

// What the field takes is what the server accepts.
const MAX_LENGTH = CONTACT_MAX;

/** Server paths of the contact, to the form field that shows the refusal. */
const SERVER_FIELDS: Record<string, keyof Errors> = {
  "contact.firstName": "firstName",
  "contact.lastName": "lastName",
  "contact.phone": "phone",
  "contact.email": "email",
  confirmed: "confirmed",
};

const MAX_SHOWN = 6;
// Folding the list must save real space: "show all" for one or two hidden items is just a click.
const FOLD_AFTER = MAX_SHOWN + 2;

export function ReviewStep({ api, data, m, goTo, draft, setDraft }: StepProps) {
  const [errors, setErrors] = useState<Errors>({});
  // The server refused something the browser let through: mark that field, in the citizen's
  // words, and put the cursor there.
  const refused = api.actionError?.fields ?? null;
  const [seenRefused, setSeenRefused] = useState(refused);
  if (refused !== seenRefused) {
    setSeenRefused(refused);
    if (refused) {
      const next: Errors = {};
      for (const path of Object.keys(refused)) {
        const name = SERVER_FIELDS[path];
        if (name)
          next[name] =
            name === "email"
              ? m.review.emailInvalid
              : name === "confirmed"
                ? m.review.confirmRequired
                : m.review.fieldInvalid;
      }
      setErrors(next);
    }
  }
  useEffect(() => {
    if (!refused) return;
    const name = Object.keys(refused)
      .map((path) => SERVER_FIELDS[path])
      .find(Boolean);
    if (name) document.querySelector<HTMLElement>(`form [name="${name}"]`)?.focus();
  }, [refused]);
  const [showAllMissing, setShowAllMissing] = useState(false);
  const missing = stillToDo(data);
  const counts = documentCountsOf(data);
  const folded = !showAllMissing && missing.length > FOLD_AFTER;
  const shownMissing = folded ? missing.slice(0, MAX_SHOWN) : missing;

  // Typed values live in the parent: going back to edit answers must not erase them.
  type TextField = Exclude<keyof ContactDraft, "renewalConsent">;
  const values: Required<Pick<ContactDraft, Exclude<TextField, "phone" | "email">>> &
    Pick<ContactDraft, "phone" | "email"> = {
    firstName:
      draft.firstName ??
      data.contact?.firstName ??
      data.household.find((member) => member.role === "richiedente")?.firstName ??
      "",
    lastName: draft.lastName ?? data.contact?.lastName ?? "",
    phone: draft.phone ?? data.contact?.phone ?? "",
    email: draft.email ?? data.contact?.email ?? "",
    note: draft.note ?? "",
  };
  // A consent: it survives going back to edit, like the typed values, and what is sent is what
  // the box shows (QA-05).
  const renewalConsent = draft.renewalConsent ?? data.renewalContactConsent ?? false;
  const field = (name: TextField) => ({
    name,
    value: values[name] ?? "",
    onChange: (event: { target: { value: string } }) =>
      setDraft({ ...draft, [name]: event.target.value }),
  });

  const isee = data.practice?.id === "isee_ordinario";

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (api.pending === "submit" || counts.checking > 0) return;
    const form = new FormData(event.currentTarget);
    const raw = {
      firstName: values.firstName.trim(),
      lastName: values.lastName.trim(),
      phone: values.phone?.trim() || undefined,
      email: values.email?.trim() || undefined,
    };

    const next: Errors = {};
    if (!raw.firstName) next.firstName = m.review.fieldRequired;
    if (!raw.lastName) next.lastName = m.review.fieldRequired;
    if (!raw.phone && !raw.email) next.contact = m.review.contactRequired;
    if (raw.email && !isEmail(raw.email)) next.email = m.review.emailInvalid;
    for (const name of ["firstName", "lastName"] as const)
      if (raw[name].length > MAX_LENGTH[name]) next[name] ??= m.review.fieldInvalid;
    if (raw.phone && raw.phone.length > MAX_LENGTH.phone) next.contact = m.review.fieldInvalid;
    if (form.get("confirmed") !== "on") next.confirmed = m.review.confirmRequired;
    setErrors(next);

    const first = Object.keys(next)[0];
    if (first) {
      const target = first === "contact" ? "phone" : first;
      (event.currentTarget.elements.namedItem(target) as HTMLElement | null)?.focus();
      return;
    }
    await api.submit({
      contact: raw,
      confirmed: true,
      note: values.note.trim() || undefined,
      // Only ISEE is renewed every year; elsewhere the preference is left untouched.
      ...(isee ? { renewalContactConsent: renewalConsent } : {}),
    });
  }

  return (
    <div className="grid gap-6">
      <div {...rise(0)}>
        <h1
          id={STEP_TITLE_ID}
          tabIndex={-1}
          className="font-display text-[clamp(1.75rem,9vw,2.125rem)] leading-[1.04] font-bold tracking-[-0.028em] outline-none"
        >
          {m.review.title}
        </h1>
        <p className="mt-2 text-lg text-ink-2">{m.review.lead}</p>
      </div>

      <ul {...rise(1, "divide-y divide-line rounded-xl bg-surface shadow-raised ring-1 ring-line")}>
        <SummaryRow
          icon={FileText}
          label={m.review.practice}
          value={data.practice?.name ?? "—"}
          onEdit={() => goTo("interview")}
          editLabel={m.review.editAnswers}
        />
        {data.household.length > 0 && (
          <SummaryRow
            icon={Users}
            label={m.review.household}
            value={listOf(
              data.language,
              data.household.map((member) => member.firstName),
            )}
            onEdit={() => goTo("interview")}
            editLabel={m.review.editAnswers}
          />
        )}
        <SummaryRow
          icon={FolderCheck}
          label={m.review.documents}
          value={documentsProgress(data.language, counts, m)}
          onEdit={() => goTo("documents")}
          editLabel={m.review.editDocuments}
        />
      </ul>

      {missing.length > 0 && (
        <section {...rise(2, "rounded-xl bg-warn-wash p-5")}>
          <h2 className="flex items-center gap-2 font-semibold text-warn">
            <AlertTriangle className="size-5" aria-hidden />
            {m.review.missingList}
          </h2>
          <ul className="mt-3 grid gap-2.5 text-ink">
            {shownMissing.map((item) => (
              <li key={item.id} className="flex gap-3">
                {/* An empty circle, not a bullet: each is something still to do. */}
                <span
                  aria-hidden
                  className="mt-1 size-4 shrink-0 rounded-full border-[1.5px] border-warn/60 bg-surface"
                />
                <ItemLabel item={item} />
              </li>
            ))}
            {folded && (
              <li>
                <button
                  type="button"
                  onClick={() => setShowAllMissing(true)}
                  className="min-h-11 rounded-sm font-semibold text-warn underline underline-offset-2"
                >
                  {format(m.review.showAll, { n: missing.length })}
                </button>
              </li>
            )}
          </ul>
          <p className="mt-3 text-sm text-ink-2">
            {plural(data.language, missing.length, m.docs.missing)}
          </p>
        </section>
      )}

      <form onSubmit={onSubmit} noValidate {...rise(3, "grid gap-5")}>
        <fieldset className="grid gap-4">
          <legend className="font-display text-xl font-semibold">{m.review.contact}</legend>
          <p className="mt-1 text-ink-2">{m.review.contactHint}</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={m.review.firstName} error={errors.firstName}>
              {(p) => (
                <Input
                  {...p}
                  {...field("firstName")}
                  autoComplete="given-name"
                  maxLength={MAX_LENGTH.firstName}
                />
              )}
            </Field>
            <Field label={m.review.lastName} error={errors.lastName}>
              {(p) => (
                <Input
                  {...p}
                  {...field("lastName")}
                  autoComplete="family-name"
                  maxLength={MAX_LENGTH.lastName}
                />
              )}
            </Field>
          </div>
          <Field label={m.review.phone} error={errors.contact ?? errors.phone}>
            {(p) => (
              <Input
                {...p}
                {...field("phone")}
                maxLength={MAX_LENGTH.phone}
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                dir="ltr"
              />
            )}
          </Field>
          <Field label={m.review.email} error={errors.email}>
            {(p) => (
              <Input
                {...p}
                {...field("email")}
                maxLength={MAX_LENGTH.email}
                type="email"
                inputMode="email"
                autoComplete="email"
                spellCheck={false}
                autoCapitalize="none"
                dir="ltr"
              />
            )}
          </Field>
          <Field label={m.review.note} optional={m.common.optional}>
            {(p) => <Textarea {...p} {...field("note")} rows={3} maxLength={1000} />}
          </Field>
        </fieldset>

        {isee && (
          <Checkbox
            look="card"
            name="renewalConsent"
            checked={renewalConsent}
            onChange={(event) => setDraft({ ...draft, renewalConsent: event.target.checked })}
            label={m.review.renewalConsent}
            hint={m.review.renewalConsentHint}
          />
        )}

        <div className="grid gap-1.5">
          <Checkbox
            look="card"
            name="confirmed"
            label={format(m.review.confirm, { org: data.organization.name })}
            aria-invalid={errors.confirmed ? true : undefined}
            aria-describedby={errors.confirmed ? "confirm-error" : undefined}
            onChange={() => errors.confirmed && setErrors((e) => ({ ...e, confirmed: undefined }))}
          />
          {errors.confirmed && (
            <p id="confirm-error" role="alert" className="text-sm font-medium text-danger">
              {errors.confirmed}
            </p>
          )}
        </div>

        <ActionErrorNotice
          error={api.actionError}
          m={m}
          onDismiss={api.clearActionError}
          fieldsMessage={m.review.checkFields}
        />

        {/* The server refuses a case with files still being read: say so before, in their
            language, and the button comes back on its own when the reading ends. */}
        {counts.checking > 0 && (
          <p id="submit-wait" className="flex items-center gap-2 text-sm text-ink-2">
            <Spinner className="size-4 shrink-0" />
            {plural(data.language, counts.checking, m.review.waitChecking)}
          </p>
        )}
        <Button
          type="submit"
          size="lg"
          loading={api.pending === "submit"}
          disabled={counts.checking > 0}
          aria-describedby={counts.checking > 0 ? "submit-wait" : undefined}
          className="min-h-14 w-full rounded-xl text-[1.0625rem]"
        >
          {data.status === "needs_citizen" ? m.request.resend : m.review.submit}
        </Button>
      </form>
    </div>
  );
}

function SummaryRow({
  icon: Icon,
  label,
  value,
  onEdit,
  editLabel,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  onEdit: () => void;
  editLabel: string;
}) {
  return (
    <li className="flex items-center gap-3.5 px-4 py-3.5">
      <span className="grid size-10 shrink-0 place-items-center rounded-[0.75rem] bg-stamp-wash text-stamp">
        <Icon className="size-5" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm text-ink-3">{label}</p>
        <p className="mt-0.5 font-semibold break-words">
          <Bidi text={value} />
        </p>
      </div>
      <button
        type="button"
        onClick={onEdit}
        className="-me-2 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-full px-3 text-sm font-semibold text-stamp transition-[background-color,transform] duration-150 ease-(--ease-out) hover:bg-stamp-wash active:scale-[0.94] active:bg-stamp-wash"
        aria-label={`${editLabel}: ${label}`}
      >
        <Pencil className="size-3.5" aria-hidden />
        <span className="sr-only sm:not-sr-only">{editLabel}</span>
      </button>
    </li>
  );
}

/** «Ali، Sara و Omar»: the list in the citizen's language, with its own separators. */
function listOf(language: string, names: string[]) {
  try {
    return new Intl.ListFormat(language, { type: "conjunction" }).format(names);
  } catch {
    return names.join(", ");
  }
}
