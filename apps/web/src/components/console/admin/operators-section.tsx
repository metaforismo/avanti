"use client";

import {
  KeyRound,
  MoreHorizontal,
  ShieldCheck,
  ShieldOff,
  UserMinus,
  UserPlus,
} from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { cn } from "@/lib/cn";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import type { OperatorSummary, TemporaryPasswordResponse } from "@avanti/contracts";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { Pill } from "@/components/ui/pill";
import { Skeleton } from "@/components/ui/skeleton";
import { apiFetch, ApiRequestError } from "@/lib/api";
import { timeAgo } from "@/lib/console/labels";
import { useOperator } from "@/lib/console/operator-context";
import { useResource } from "@/lib/console/use-resource";
import { initialsOf } from "@/lib/console/initials";
import { useHashTarget, useOpenOnHash } from "@/lib/console/use-hash-target";
import { focusFirstError, isEmail, text } from "@/lib/validation";
import { PANEL } from "./panel";
import { SplitSection } from "./setting-row";

type Risky = "password" | "mfa" | "deactivate" | "promote" | "demote";

/** Every change to someone's access is confirmed, naming the person and what happens to them. */
const RISKY: Record<
  Risky,
  { title: string; description: string; effect: string; action: string; danger: boolean }
> = {
  password: {
    title: "Dare una nuova password?",
    description: "Quella attuale smette di funzionare subito.",
    effect:
      "viene disconnesso da tutti i dispositivi e al prossimo accesso sceglie una password sua.",
    action: "Crea password temporanea",
    danger: false,
  },
  mfa: {
    title: "Azzerare la verifica in due passaggi?",
    description:
      "Fallo solo se hai riconosciuto la persona: per esempio ha perso il telefono e i codici di recupero.",
    effect:
      "entrerà con la sola password e, se il CAF la richiede, dovrà riattivarla subito. L'azione finisce nel registro attività.",
    action: "Azzera verifica",
    danger: true,
  },
  deactivate: {
    title: "Disattivare l'operatore?",
    description: "Le sue pratiche restano, assegnate come prima.",
    effect: "viene disconnesso subito e non può più accedere finché non lo riattivi.",
    action: "Disattiva",
    danger: true,
  },
  promote: {
    title: "Rendere amministratore?",
    description:
      "Gli amministratori gestiscono operatori, sportelli, parametri e registro attività.",
    effect: "potrà creare e disattivare operatori e cambiare le impostazioni del CAF.",
    action: "Rendi amministratore",
    danger: false,
  },
  demote: {
    title: "Togliere il ruolo di amministratore?",
    description: "Continuerà a lavorare sulle pratiche.",
    effect: "non potrà più gestire operatori, sportelli e impostazioni.",
    action: "Rendi operatore",
    danger: false,
  },
};

export function OperatorsSection() {
  const me = useOperator();
  const list = useResource<OperatorSummary[]>("/api/operators");
  const [adding, setAdding] = useState(false);
  const section = useRef<HTMLElement>(null);
  // Opened from a link or replaced by the password dialog, the form has no opener to go back to.
  const addButton = useRef<HTMLButtonElement>(null);
  useHashTarget(["#operatori"], section);
  // «Aggiungi un collega» from the first steps lands with the form already open.
  useOpenOnHash("#nuovo-operatore", () => {
    setAdding(true);
    return true;
  });
  const [issued, setIssued] = useState<TemporaryPasswordResponse | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<{ kind: Risky; operator: OperatorSummary } | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  // The «⋯» of the person being changed: confirmations and the new password go back to it, not
  // to the top of the page (the dialogs open from a menu item that no longer exists).
  const menus = useRef(new Map<string, HTMLButtonElement>());
  const opener = useRef<HTMLElement | null>(null);

  async function act(key: string, run: () => Promise<unknown>, inDialog = false) {
    setPending(key);
    setError(null);
    setConfirmError(null);
    try {
      await run();
      list.reload();
      return true;
    } catch (err) {
      // An open dialog hides the rest of the page from assistive tech: say it where they are.
      (inDialog ? setConfirmError : setError)(
        err instanceof ApiRequestError ? err.message : "Operazione non riuscita. Riprova.",
      );
      return false;
    } finally {
      setPending(null);
    }
  }

  const ask = (kind: Risky, operator: OperatorSummary) => {
    setError(null);
    setConfirmError(null);
    opener.current = menus.current.get(operator.id) ?? null;
    setConfirming({ kind, operator });
  };

  async function confirm() {
    if (!confirming) return;
    const { kind, operator } = confirming;
    const base = `/api/operators/${operator.id}`;
    const done = await act(
      `${kind}:${operator.id}`,
      async () => {
        if (kind === "password")
          setIssued(
            await apiFetch<TemporaryPasswordResponse>(`${base}/reset-password`, { method: "POST" }),
          );
        else if (kind === "mfa") await apiFetch(`${base}/reset-mfa`, { method: "POST", body: {} });
        else
          await apiFetch(base, {
            method: "PATCH",
            body:
              kind === "deactivate"
                ? { active: false }
                : { role: kind === "promote" ? "admin" : "operator" },
          });
      },
      true,
    );
    if (done) setConfirming(null);
  }

  const reactivate = (operator: OperatorSummary) =>
    act(`activate:${operator.id}`, () =>
      apiFetch(`/api/operators/${operator.id}`, { method: "PATCH", body: { active: true } }),
    );

  return (
    <section ref={section} id="operatori" aria-labelledby="operators-title">
      <SplitSection
        titleId="operators-title"
        title="Operatori"
        lead="Chi può accedere alla console di questo CAF."
        actions={
          <Button
            ref={addButton}
            variant="secondary"
            size="sm"
            onClick={() => {
              opener.current = addButton.current;
              setAdding(true);
            }}
          >
            <UserPlus className="size-4" aria-hidden />
            Aggiungi operatore
          </Button>
        }
      >
        {error && (
          <Notice tone="danger" className="mb-4">
            {error}
          </Notice>
        )}

        {list.status === "error" && !list.data ? (
          <Notice tone="danger" className="mb-4">
            Elenco non disponibile: {list.error.message}
          </Notice>
        ) : !list.data ? (
          <Skeleton className="h-32 rounded-md" />
        ) : (
          <ul className={cn(PANEL, "divide-y divide-line overflow-hidden")}>
            {list.data.map((operator) => {
              const isMe = operator.id === me.id;
              return (
                <li
                  key={operator.id}
                  className="flex items-center gap-3 px-4 py-3 transition-colors duration-100 hover:bg-sunk/40 sm:px-5"
                >
                  <span
                    aria-hidden
                    className={cn(
                      "grid size-9 shrink-0 place-items-center rounded-full text-[0.8125rem] font-bold",
                      operator.active ? "bg-contrast text-on-contrast" : "bg-sunk text-ink-2",
                    )}
                  >
                    {initialsOf(operator.name)}
                  </span>
                  <div className="min-w-0 flex-1">
                    {/* One status mark per row: «Disattivato». Role and two-step are facts, in words. */}
                    <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                      {operator.name}
                      {isMe && <span className="font-normal text-ink-3">(tu)</span>}
                      {!operator.active && (
                        <Pill className="text-[0.8125rem]" tone="muted">
                          Disattivato
                        </Pill>
                      )}
                    </p>
                    <p
                      className="truncate text-[0.8125rem] text-ink-3"
                      title={`${operator.email}, ${operator.lastLoginAt ? `ultimo accesso ${timeAgo(operator.lastLoginAt)}` : "mai entrato"}`}
                    >
                      {operator.role === "admin" && (
                        <span className="font-medium text-ink-2">Amministratore · </span>
                      )}
                      {operator.email} ·{" "}
                      {operator.lastLoginAt
                        ? `ultimo accesso ${timeAgo(operator.lastLoginAt)}`
                        : "mai entrato"}
                      {operator.mfaEnabled && " · verifica in due passaggi"}
                    </p>
                  </div>
                  {!isMe && (
                    <div className="flex shrink-0 items-center gap-1.5">
                      {!operator.active && (
                        <Button
                          variant="secondary"
                          size="sm"
                          loading={pending === `activate:${operator.id}`}
                          onClick={() => void reactivate(operator)}
                        >
                          Riattiva
                        </Button>
                      )}
                      <OperatorMenu
                        operator={operator}
                        onAsk={ask}
                        triggerRef={(node) => {
                          if (node) menus.current.set(operator.id, node);
                          else menus.current.delete(operator.id);
                        }}
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        <Dialog
          open={adding}
          onOpenChange={setAdding}
          returnFocusTo={addButton}
          title="Nuovo operatore"
          description="Riceverà una password temporanea da cambiare al primo accesso."
        >
          <AddOperatorForm
            onCreated={(result) => {
              opener.current = addButton.current;
              setAdding(false);
              setIssued(result);
              list.reload();
            }}
          />
        </Dialog>

        <Dialog
          open={confirming !== null}
          onOpenChange={(open) => !open && setConfirming(null)}
          returnFocusTo={opener}
          title={confirming ? RISKY[confirming.kind].title : ""}
          description={confirming ? RISKY[confirming.kind].description : undefined}
        >
          {confirming && (
            <div className="grid gap-4">
              <p className="text-ink-2">
                <span className="font-semibold text-ink">{confirming.operator.name}</span>{" "}
                {RISKY[confirming.kind].effect}
              </p>
              {confirmError && <Notice tone="danger">{confirmError}</Notice>}
              <div className="flex flex-wrap gap-3">
                <Button
                  variant={RISKY[confirming.kind].danger ? "danger" : "primary"}
                  loading={pending === `${confirming.kind}:${confirming.operator.id}`}
                  onClick={() => void confirm()}
                >
                  {RISKY[confirming.kind].action}
                </Button>
                <Button variant="ghost" onClick={() => setConfirming(null)}>
                  Annulla
                </Button>
              </div>
            </div>
          )}
        </Dialog>

        <Dialog
          open={issued !== null}
          onOpenChange={(open) => !open && setIssued(null)}
          // A new colleague's password goes back to «Aggiungi operatore», a reset to its «⋯».
          returnFocusTo={opener}
          dismissible={false}
          title="Password temporanea"
          description="Non la vedrai più: comunicala di persona o per telefono, non per email."
        >
          {issued && <IssuedAccess issued={issued} onDone={() => setIssued(null)} />}
        </Dialog>
      </SplitSection>
    </section>
  );
}

function MenuItem({
  children,
  onSelect,
  danger,
  disabled,
}: {
  children: ReactNode;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <DropdownMenu.Item
      onSelect={onSelect}
      disabled={disabled}
      className={cn(
        "flex h-10 cursor-pointer items-center gap-2.5 rounded-sm px-3 text-body-sm outline-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-45 data-[highlighted]:bg-sunk",
        danger && "text-danger",
      )}
    >
      {children}
    </DropdownMenu.Item>
  );
}

/** Access changes live in a menu: four buttons per row don't fit a 720 px column or a phone. */
function OperatorMenu({
  operator,
  onAsk,
  triggerRef,
}: {
  operator: OperatorSummary;
  onAsk: (kind: Risky, operator: OperatorSummary) => void;
  triggerRef: (node: HTMLButtonElement | null) => void;
}) {
  const icon = "size-4 shrink-0 text-ink-3";
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button
          ref={triggerRef}
          variant="ghost"
          size="icon-sm"
          aria-label={`Azioni per ${operator.name}`}
          className="data-[state=open]:bg-sunk data-[state=open]:text-ink max-lg:size-11"
        >
          <MoreHorizontal className="size-4.5" aria-hidden />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={6}
          collisionPadding={8}
          className="z-50 min-w-56 origin-(--radix-dropdown-menu-content-transform-origin) animate-pop rounded-md bg-surface p-1 shadow-float ring-1 ring-line data-[state=closed]:animate-sink"
        >
          <MenuItem disabled={!operator.active} onSelect={() => onAsk("password", operator)}>
            <KeyRound className={icon} aria-hidden />
            Nuova password
          </MenuItem>
          {operator.mfaEnabled && (
            <MenuItem onSelect={() => onAsk("mfa", operator)}>
              <ShieldOff className={icon} aria-hidden />
              Azzera verifica
            </MenuItem>
          )}
          <MenuItem
            onSelect={() => onAsk(operator.role === "admin" ? "demote" : "promote", operator)}
          >
            <ShieldCheck className={icon} aria-hidden />
            {operator.role === "admin" ? "Rendi operatore" : "Rendi amministratore"}
          </MenuItem>
          {operator.active && (
            <>
              <DropdownMenu.Separator className="my-1 h-px bg-line" />
              <MenuItem danger onSelect={() => onAsk("deactivate", operator)}>
                <UserMinus className="size-4 shrink-0" aria-hidden />
                Disattiva
              </MenuItem>
            </>
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/**
 * Everything the colleague needs to sign in: where, with which email and the password. Without
 * the address, «the password» alone leaves them asking where to type it.
 */
function IssuedAccess({
  issued,
  onDone,
}: {
  issued: TemporaryPasswordResponse;
  onDone: () => void;
}) {
  // Rendered only in the browser, inside a dialog opened by a click.
  const address = `${window.location.origin}/console/accedi`;
  return (
    <div className="grid gap-4">
      <p className="text-ink-2">
        Per <span className="font-semibold text-ink">{issued.operator.name}</span>: per entrare
        servono questi tre dati.
      </p>
      <dl className="divide-y divide-line rounded-md border border-line">
        <AccessRow label="Indirizzo della console" value={address} copyLabel="indirizzo">
          <span className="notranslate font-mono text-sm break-all" dir="ltr">
            {address}
          </span>
        </AccessRow>
        <AccessRow label="Email" value={issued.operator.email} copyLabel="email">
          <span className="font-semibold break-all">{issued.operator.email}</span>
        </AccessRow>
        <AccessRow
          label="Password temporanea"
          value={issued.temporaryPassword}
          copyLabel="password"
        >
          <span
            className="inline-block rounded-sm bg-sunk px-2.5 py-1 font-mono text-xl tracking-wider select-all"
            translate="no"
          >
            {issued.temporaryPassword}
          </span>
        </AccessRow>
      </dl>
      <p className="text-sm text-ink-3">
        Vale 7 giorni. Al prossimo accesso {issued.operator.name} sceglie una password sua.
      </p>
      <Button onClick={onDone}>Fatto</Button>
    </div>
  );
}

function AccessRow({
  label,
  value,
  copyLabel,
  children,
}: {
  label: string;
  value: string;
  copyLabel: string;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-1 px-4 py-3">
      <dt className="text-sm text-ink-3">{label}</dt>
      <dd className="flex items-center justify-between gap-2">
        <span className="min-w-0">{children}</span>
        <CopyButton
          value={value}
          iconOnly
          labels={{
            copy: `Copia ${copyLabel}`,
            copied: "Copiato",
            announce: `Copiato negli appunti: ${label.toLowerCase()}.`,
            failed: "Copia non riuscita: selezionalo a mano.",
          }}
        />
      </dd>
    </div>
  );
}

function AddOperatorForm({
  onCreated,
}: {
  onCreated: (result: TemporaryPasswordResponse) => void;
}) {
  const [errors, setErrors] = useState<{ name?: string; email?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    const name = text(data.get("name"));
    const email = text(data.get("email")).toLowerCase();
    const role = data.get("role") === "admin" ? "admin" : "operator";
    const next: typeof errors = {};
    if (name.length < 2) next.name = "Scrivi nome e cognome.";
    if (!isEmail(email)) next.email = "Controlla l'email.";
    setErrors(next);
    if (focusFirstError(event.currentTarget, next)) return;
    setPending(true);
    setFormError(null);
    try {
      onCreated(
        await apiFetch<TemporaryPasswordResponse>("/api/operators", {
          method: "POST",
          body: { name, email, role },
        }),
      );
    } catch (error) {
      setFormError(
        error instanceof ApiRequestError ? error.message : "Creazione non riuscita. Riprova.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4">
      <Field label="Nome e cognome" error={errors.name}>
        {(p) => <Input {...p} name="name" autoComplete="off" />}
      </Field>
      <Field label="Email di lavoro" error={errors.email}>
        {(p) => (
          <Input
            {...p}
            name="email"
            type="email"
            inputMode="email"
            autoComplete="off"
            spellCheck={false}
          />
        )}
      </Field>
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">Ruolo</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {[
            { value: "operator", label: "Operatore", hint: "Lavora le pratiche" },
            {
              value: "admin",
              label: "Amministratore",
              hint: "Anche operatori, sportelli e impostazioni",
            },
          ].map((option) => (
            <label
              key={option.value}
              className="flex cursor-pointer items-start gap-3 rounded-md p-3 ring-1 ring-line-strong ring-inset has-[:checked]:ring-2 has-[:checked]:ring-stamp"
            >
              <input
                type="radio"
                name="role"
                value={option.value}
                defaultChecked={option.value === "operator"}
                className="mt-1 accent-stamp"
              />
              <span>
                <span className="block font-semibold">{option.label}</span>
                <span className="text-sm text-ink-3">{option.hint}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {formError && <Notice tone="danger">{formError}</Notice>}
      <Button type="submit" loading={pending}>
        Crea operatore
      </Button>
    </form>
  );
}
