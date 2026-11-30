import type { ErrorRecord } from "./logging";
import type { Hono, Context } from "hono";
import type { Database } from "@avanti/db";
import type { FileStorage } from "./storage";
import type { Intelligence } from "./ai";
import type { CaseRow } from "./dossier";
import type { mfaCipher } from "./mfa";
import { sessions, operators } from "@avanti/db";
import type { z } from "zod";
import { ApiFailure } from "./security";
import type { NotificationOptions } from "./notification-config";

export interface ApiOptions {
  db: Database;
  notifications?: NotificationOptions;
  storage: FileStorage;
  ai?: Intelligence;
  clock?: () => Date;
  publicUrl?: string;
  production?: boolean;
  trustProxy?: boolean;
  errorLogger?: (record: ErrorRecord) => void;
  storageLogger?: (record: {
    op: string;
    caseId: string;
    documentId: string;
    errorName: string;
  }) => void;
  rateLimitSecret?: string;
  mfaEncryptionKey?: string;
  mfaLocalKeyPath?: string;
  vercel?: boolean;
  cronSecret?: string;
  appVersion?: { commit?: string; tag?: string };
  background?: (work: () => Promise<void>) => void;
  transport?: "fetch" | "node";
  clientAddress?: (context: ApiContext) => string | null;
  logger?: (record: {
    requestId: string;
    category: string;
    status: number;
    durationMs: number;
  }) => void;
}
export interface ApiEnv {
  Bindings: { incoming?: { socket: { remoteAddress?: string } } };
  Variables: {
    operator: typeof operators.$inferSelect;
    session: typeof sessions.$inferSelect;
    citizen: CaseRow;
    /** Set by the citizen's own erasure: the link is gone on purpose, not rotated mid-request. */
    citizenErased: boolean;
    requestId: string;
    bodyTooLarge: boolean;
    jsonTooLarge: boolean;
  };
}
export type App = Hono<ApiEnv>;
export type ApiContext = Context<ApiEnv>;
export interface Services extends ApiOptions {
  mfa: ReturnType<typeof mfaCipher>;
  notifications: NotificationOptions;
  clock: () => Date;
  ai: Intelligence;
  publicUrl: string;
  production: boolean;
}
export async function body<T>(c: ApiContext, schema: z.ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw new ApiFailure("bad_request", 400, "Richiesta non valida.");
  }
  return parse(schema, raw);
}
export function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    // Only the path of each refused input, never its value: the page marks the field itself.
    const fields: Record<string, string> = {};
    for (const issue of result.error.issues) {
      const path = issue.path.map(String).join(".");
      if (path) fields[path] ??= "Valore non valido.";
    }
    throw new ApiFailure(
      "bad_request",
      400,
      "Controlla i dati inseriti.",
      Object.keys(fields).length ? fields : undefined,
    );
  }
  return result.data;
}
export function citizenEditable(row: Pick<CaseRow, "status">) {
  return row.status === "intake" || row.status === "needs_citizen";
}
export function mutableCitizen(row: CaseRow) {
  if (!citizenEditable(row))
    throw new ApiFailure("conflict", 409, "Il fascicolo è in revisione. Contatta lo sportello.");
}
