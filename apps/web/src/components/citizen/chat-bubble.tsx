"use client";

import { Sparkles } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { WithCallLinks } from "./call-links";

/*
 * The answer just tapped on a question card, on its way to the bubble that records it (design
 * audit C16): where its words were, so the bubble can arrive from there. Only for a few seconds
 * and only for the bubble that says the same words.
 */
let handed: { rect: DOMRect; text: string; at: number } | null = null;

export function handAnswer(from: Element, text: string) {
  handed = { rect: from.getBoundingClientRect(), text, at: performance.now() };
}

const fresh = (text: string) =>
  handed &&
  performance.now() - handed.at < 8000 &&
  text.toLocaleLowerCase().includes(handed.text.toLocaleLowerCase())
    ? handed
    : null;

/**
 * One turn of a conversation with Avanti. The citizen's words sit in a bubble on their side; the
 * assistant's reply reads as plain text under its name and mark, so an automated answer never
 * passes for a person's (AI Act art. 50) and long explanations stay easy to read.
 */
export function ChatBubble({
  from,
  label,
  text,
  before,
  context,
  children,
}: {
  from: "citizen" | "assistant";
  /** Who is speaking. The citizen's own turns show it only to screen readers. */
  label?: string;
  text: string;
  /** Shown above the text, for what must be read first. */
  before?: ReactNode;
  /** The question a citizen's short answer replies to, quoted like a chat reply. */
  context?: string | null;
  /** Shown below the text: sources, follow-up actions. */
  children?: ReactNode;
}) {
  if (from === "citizen") {
    return (
      <CitizenBubble text={text} context={context} label={label}>
        {children}
      </CitizenBubble>
    );
  }
  return (
    <li className="flex animate-rise gap-3">
      <AssistantAvatar />
      <div className="min-w-0 flex-1 pt-0.5">
        {label && <span className="sr-only">{label}: </span>}
        {before}
        <p
          dir="auto"
          className="text-[1.0625rem] leading-relaxed break-words whitespace-pre-line text-ink"
        >
          <WithCallLinks text={text} />
        </p>
        {children}
      </div>
    </li>
  );
}

function CitizenBubble({
  text,
  context,
  label,
  children,
}: {
  text: string;
  context?: string | null;
  label?: string;
  children?: ReactNode;
}) {
  const bubble = useRef<HTMLDivElement>(null);
  // An answer tapped on the card a moment ago travels from the key to here; anything else
  // grows from its corner, like a message in any chat app.
  const [travels] = useState(
    () =>
      typeof window !== "undefined" &&
      fresh(text) !== null &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useLayoutEffect(() => {
    const from = fresh(text);
    const element = bubble.current;
    if (!travels || !from || !element) return;
    handed = null;
    const to = element.getBoundingClientRect();
    const dx = from.rect.left - to.left;
    const dy = from.rect.top + from.rect.height / 2 - (to.top + to.height / 2);
    const easing =
      getComputedStyle(document.documentElement).getPropertyValue("--ease-in-out").trim() ||
      "ease-in-out";
    element.animate(
      [
        { transform: `translate(${dx}px, ${dy}px)`, opacity: 0.5 },
        { transform: "translate(0, 0)", opacity: 1 },
      ],
      { duration: 280, easing },
    );
  }, [text, travels]);

  {
    return (
      <li data-from="citizen" className="flex scroll-mt-40 justify-end">
        {/* The citizen's own words in the ink of the stamp, on their side. */}
        <div
          ref={bubble}
          className={cn(
            "max-w-[85%] origin-bottom-right rounded-3xl rounded-ee-md bg-stamp px-4 py-2.5 text-on-stamp rtl:origin-bottom-left",
            !travels && "animate-pop",
          )}
        >
          {/* The question first, then who answered: «Hai un'auto? Tu: No», not «Tu: Hai
              un'auto?». The question is a one-line caption: the answer is what is new. */}
          {context && (
            <p dir="auto" className="truncate text-[0.8125rem] leading-snug text-on-stamp/75">
              {context}
            </p>
          )}
          {/* The hidden label sits outside the paragraph: `dir="auto"` takes the direction of
              the first strong letter, and an Arabic «أنت» first turned an Italian sentence
              around, its full stop at the start (design audit C1). */}
          {label && <span className="sr-only">{label}: </span>}
          <p
            dir="auto"
            className={cn(
              "break-words whitespace-pre-line",
              context && "mt-0.5 text-[1.0625rem] leading-snug font-semibold",
            )}
          >
            {text}
          </p>
          {children}
        </div>
      </li>
    );
  }
}

/** The assistant's mark beside each automated reply (AI Act art. 50 transparency). */
export function AssistantAvatar() {
  return (
    <span
      aria-hidden
      className="grid size-7 shrink-0 place-items-center rounded-full bg-stamp-wash text-stamp ring-1 ring-stamp/20"
    >
      <Sparkles className="size-3.5" />
    </span>
  );
}

/** While Avanti reads: the mark and a softly shimmering line, as the chat apps do. */
export function Thinking({ text }: { label?: string; text: string }) {
  return (
    <li className="flex gap-3" aria-label={text}>
      <AssistantAvatar />
      <p aria-hidden className="text-shimmer pt-0.5 text-[1.0625rem]">
        {text}
      </p>
    </li>
  );
}
