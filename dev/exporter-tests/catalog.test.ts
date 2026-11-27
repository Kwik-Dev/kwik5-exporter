/**
 * dev/exporter-tests/catalog.test.ts — the verb catalog must agree everywhere.
 *
 * The same twenty verbs are written down in four places:
 *
 *   1. PROTOCOL.md section 5          (the contract)
 *   2. src/exporter/protocol.ts       (what the panel knows)
 *   3. dev/rest-stub/server.ts        (what the stub answers)
 *   4. kwik5-CLI/lua/lib/exporter.lua (what the CLI sends)  ← other repo
 *
 * This checks 1-3, which live here, against each other. (4) cannot be read from
 * this repo, but the CLI's own tests pin its catalog to a literal list, so the
 * contract document is the only thing joining the two halves — which is precisely
 * why it is worth asserting rather than trusting.
 *
 * Parsing the Markdown is deliberate: it is brittle, and it should fail if the
 * table is restructured, because a silently empty parse would make the
 * comparison vacuous.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { CATALOG } from "../../src/exporter/protocol";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** The verb names in PROTOCOL.md section 5's table. */
function documentedVerbs(): string[] {
  const md = readFileSync(join(root, "PROTOCOL.md"), "utf8");
  const start = md.indexOf("## 5. Verbs");
  const end = md.indexOf("## 6. Errors");
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  const section = md.slice(start, end);
  const names = [...section.matchAll(/^\| `([A-Za-z.]+)` \|/gm)].map((m) => m[1]);
  expect(names.length).toBeGreaterThan(0);
  return [...names].sort();
}

/** The verb names the stub implements. */
function stubVerbs(): string[] {
  const ts = readFileSync(join(root, "dev", "rest-stub", "server.ts"), "utf8");
  const start = ts.indexOf("const VERBS: Record<string, VerbFn> = {");
  expect(start).toBeGreaterThan(-1);
  const body = ts.slice(start, ts.indexOf("/** The §5 catalog as machine-readable metadata"));
  const names = [...body.matchAll(/^ {2}"?([A-Za-z.]+)"?:\s*\(/gm)].map((m) => m[1]);
  expect(names.length).toBeGreaterThan(0);
  return [...names].sort();
}

describe("the verb catalog", () => {
  test("PROTOCOL.md section 5 lists exactly what the panel implements", () => {
    expect([...CATALOG].sort()).toEqual(documentedVerbs());
  });

  test("the stub implements exactly what the panel implements", () => {
    expect(stubVerbs()).toEqual([...CATALOG].sort());
  });

  // A parse that silently returns nothing would make both tests above pass
  // against an empty list on one side, so the count is pinned independently.
  test("is twenty verbs, in all three places", () => {
    expect(CATALOG.length).toBe(20);
    expect(documentedVerbs().length).toBe(20);
    expect(stubVerbs().length).toBe(20);
  });

  test("has no duplicates", () => {
    expect(new Set(CATALOG).size).toBe(CATALOG.length);
    expect(new Set(documentedVerbs()).size).toBe(20);
    expect(new Set(stubVerbs()).size).toBe(20);
  });
});
