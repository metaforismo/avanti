import type { Metadata } from "next";

/**
 * Metadata of a public page: its own canonical URL and Open Graph block. A page's `openGraph`
 * replaces the root's whole object, so type, locale and site name are repeated here; the image
 * comes from app/(site)/opengraph-image.tsx.
 */
export function sitePage({
  title,
  description,
  path,
  shareTitle,
}: {
  /** The page title, before the root template adds « · Avanti». */
  title: string | { absolute: string };
  description: string;
  path: `/${string}`;
  /** The title of the shared card, when it is not the page title. */
  shareTitle?: string;
}): Metadata {
  const plain = typeof title === "string" ? `${title} · Avanti` : title.absolute;
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      type: "website",
      locale: "it_IT",
      siteName: "Avanti",
      title: shareTitle ?? plain,
      description,
      url: path,
    },
    twitter: { card: "summary_large_image" },
  };
}
