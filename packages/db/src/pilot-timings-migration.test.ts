import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { expect, it } from "vitest";
import { repoRoot } from "./client";

it("the register arrives off and empty, and its table refuses names, instants and stray rows", async () => {
  const client = new PGlite({ extensions: { pg_trgm } });
  const migration = (tag: string) =>
    readFile(join(repoRoot, `packages/db/migrations/${tag}.sql`), "utf8");
  const journal: { entries: { tag: string; when: number }[] } = JSON.parse(
    await readFile(join(repoRoot, "packages/db/migrations/meta/_journal.json"), "utf8"),
  );
  const tag = "0033_pilot_timings";
  try {
    const index = journal.entries.findIndex((entry) => entry.tag === tag);
    expect(index).toBeGreaterThan(0);
    // The migrator skips an entry older than the last one it applied.
    expect(journal.entries[index]!.when).toBeGreaterThan(journal.entries[index - 1]!.when);
    for (const entry of journal.entries.slice(0, index))
      await client.exec(await migration(entry.tag));
    await client.exec(`
      INSERT INTO organizations VALUES ('org','ESEMPIO','caf');
      INSERT INTO offices (id,organization_id,slug,name,address,city)
        VALUES ('office','org','test','Sportello','Via Test','Roma');
      INSERT INTO settings (organization_id,link_days) VALUES ('org',45);
      INSERT INTO cases (id,organization_id,office_id,token_hash,reference,language,status,created_at,updated_at,expires_at)
        VALUES ('case','org','office','hash','AV-TEST','it','closed',now(),now(),now()+interval '60 days');
    `);
    await client.exec(await migration(tag));
    expect((await client.query("select link_days,pilot_timings from settings")).rows).toEqual([
      { link_days: 45, pilot_timings: false },
    ]);
    expect((await client.query("select id from pilot_timings")).rows).toEqual([]);

    const usual = (values: Record<string, string | undefined>) => {
      const row = {
        id: "'x'",
        organization_id: "'org'",
        office_id: "'office'",
        path: "'abituale'",
        practice_id: "'isee_ordinario'",
        seconds: "600",
        source: "'manual'",
        outcome: "'worked'",
        week: "'2027-01-11'",
        ...values,
      };
      return client.exec(
        `INSERT INTO pilot_timings (${Object.keys(row).join()}) VALUES (${Object.values(row).join()})`,
      );
    };
    for (const wrong of [
      { code: "'ROSSI'" },
      { code: "'RSSMRA80A01H501U'" },
      { week: "'2027-01-12'" },
      { seconds: "36001" },
      { case_id: "'case'" },
      { office_id: "'altro'" },
    ])
      await expect(usual(wrong), JSON.stringify(wrong)).rejects.toThrow();
    await usual({ code: "'B-014'" });
    // A finished case outlives its dossier, with no way back to it.
    await usual({ id: "'y'", path: "'avanti'", case_id: "'case'" });
    await client.exec("delete from cases");
    expect((await client.query("select id,case_id from pilot_timings order by id")).rows).toEqual([
      { id: "x", case_id: null },
      { id: "y", case_id: null },
    ]);
  } finally {
    await client.close();
  }
});
