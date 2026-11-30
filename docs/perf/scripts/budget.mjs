// The performance budget against the production build. Usage, with `next start` on 3412 (see the
// head of ../audit-2026-12.md): `node docs/perf/scripts/budget.mjs` from the repository root.
//
// The budget lives in apps/web/e2e/perf-budget.spec.ts (the table at the top). On the dev server
// that spec checks CLS only: dev chunks are unminified and carry HMR, so their size says nothing.
// Here the same spec runs against the build, where the initial-JS lines count too.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const BASE = process.env.BASE ?? "http://localhost:3412";
const web = fileURLToPath(new URL("../../../apps/web/", import.meta.url));

const health = await fetch(`${BASE}/api/health`).catch(() => null);
if (!health?.ok) {
  console.error(`No build answering on ${BASE}: start it first (next start -p 3412).`);
  process.exit(1);
}

const run = spawnSync(
  "npx",
  ["playwright", "test", "e2e/perf-budget.spec.ts", "--project=perf", "--workers=1"],
  { cwd: web, stdio: "inherit", env: { ...process.env, E2E_BASE_URL: BASE } },
);
process.exit(run.status ?? 1);
