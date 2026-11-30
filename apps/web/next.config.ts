import type { NextConfig } from "next";
import { pageSecurityHeaders } from "./src/lib/security-headers";

const production = process.env.NODE_ENV === "production";

// Files that change only with a deploy: a day in browsers and CDNs instead of a revalidation on
// every request (the share image's URL already changes with its content).
const METADATA_FILES = [
  "/robots.txt",
  "/sitemap.xml",
  "/icon.svg",
  "/apple-icon",
  "/opengraph-image-:hash",
];
const metadataCache = METADATA_FILES.map((source) => ({
  source,
  headers: [
    { key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" },
  ],
}));

const nextConfig: NextConfig = {
  headers: async () => [...pageSecurityHeaders(production), ...(production ? metadataCache : [])],
  transpilePackages: ["@avanti/contracts", "@avanti/core", "@avanti/api", "@avanti/db"],
  // The PDF parser worker needs a real Node module path, not a Turbopack module ID.
  serverExternalPackages: ["@electric-sql/pglite", "pdf-lib"],
  outputFileTracingIncludes: {
    "/api/**/*": [
      "../../packages/db/migrations/**/*",
      "../../packages/api/assets/fonts/**/*",
      "../../packages/api/assets/pdf-*.cjs",
    ],
  },
  logging: { incomingRequests: false },
  poweredByHeader: false,
  devIndicators: false,
  typedRoutes: true,
};

export default function configureNext(phase: string): NextConfig {
  if (
    phase === "phase-production-server" &&
    process.env.VERCEL !== "1" &&
    process.env.TRUST_PROXY !== "1"
  )
    throw new Error(
      "Next Fetch cannot read the client socket: configure TRUST_PROXY=1 behind a trusted proxy before starting Avanti.",
    );
  return nextConfig;
}
