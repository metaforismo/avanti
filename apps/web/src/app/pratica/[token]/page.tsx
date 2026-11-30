import type { Metadata } from "next";
import { headers } from "next/headers";
import { preload } from "react-dom";
import { CitizenApp } from "@/components/citizen/citizen-app";
import { PlainType } from "@/components/brand/plain-type";
import { casePath, reusesFetchPreload } from "@/lib/citizen/case-path";
import { loadCase } from "@/lib/citizen/load-case";
import { MESSAGES } from "@/lib/citizen/messages";

// The token in the URL is a capability: never leak it via Referer or indexing.
const PRIVATE = {
  robots: { index: false, follow: false },
  referrer: "no-referrer",
} satisfies Metadata;

export async function generateMetadata({
  params,
}: PageProps<"/pratica/[token]">): Promise<Metadata> {
  const initial = await loadCase((await params).token);
  const language = initial?.kind === "ready" ? initial.data.language : "it";
  return { ...PRIVATE, title: MESSAGES[language].common.pageTitle };
}

export default async function CasePage({ params }: PageProps<"/pratica/[token]">) {
  const { token } = await params;
  // Read with the page: the first step is in the HTML (the page is dynamic, `no-store`, and
  // depends on the token, so no shared cache ever holds it). Only the case language's strings
  // travel with it.
  const initial = await loadCase(token);
  const language = initial?.kind === "ready" ? initial.data.language : null;
  // The server could not read the case: the browser will, so let it start with the scripts.
  // In a Chromium production build the app's first fetch reuses this response (same URL, mode
  // and credentials); browsers that would download it twice get no preload.
  if (!initial && reusesFetchPreload((await headers()).get("user-agent"))) {
    preload(casePath(token), { as: "fetch", crossOrigin: "anonymous" });
  }
  return (
    <PlainType>
      <CitizenApp
        token={token}
        initial={initial}
        catalog={
          language && language !== "it" ? { language, messages: MESSAGES[language] } : undefined
        }
      />
    </PlainType>
  );
}
