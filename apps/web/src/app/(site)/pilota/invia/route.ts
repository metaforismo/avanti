import { app, configureRuntimeBackground } from "@avanti/api";
import { PilotLeadRequest } from "@avanti/contracts";
import { after } from "next/server";
import { firstLeadField, leadErrors, leadFromForm } from "@/lib/site/pilot-lead";

configureRuntimeBackground(after);

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The pilot form without JavaScript: the browser posts its fields here. They are checked with
 * the API's contract and sent to `POST /api/leads` in this same process, with the request's
 * own headers (origin check and rate limit see the visitor), then the visitor lands on a page
 * that says how it went. Nothing typed ends up in a URL: only the outcome and a field name.
 */
export async function POST(request: Request) {
  const outcome = (query: string) =>
    Response.redirect(new URL(`/pilota?${query}`, request.url), 303);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return outcome("esito=errore");
  }
  const checked = PilotLeadRequest.safeParse(leadFromForm(form));
  if (!checked.success) {
    const field = firstLeadField(leadErrors(checked.error.issues));
    return outcome(field ? `esito=controlla&campo=${field}` : "esito=errore");
  }

  const headers = new Headers(request.headers);
  headers.set("Content-Type", "application/json");
  headers.set("Accept", "application/json");
  headers.delete("Content-Length");
  let response: Response;
  try {
    response = await app.fetch(
      new Request(new URL("/api/leads", request.url), {
        method: "POST",
        headers,
        body: JSON.stringify(checked.data),
      }),
    );
  } catch {
    return outcome("esito=errore");
  }
  if (response.ok) return outcome("esito=ricevuta");
  return outcome(response.status === 429 ? "esito=attendi" : "esito=errore");
}
