#!/usr/bin/env node
/**
 * prebuild guard: plugin/kwik/base-proj/ is generated (see .gitignore) by
 * copy_photoshop.sh + copy_solar2d.sh from the sibling kwik5-project-template
 * checkout, and webpack's CopyPlugin happily ships whatever is on disk. Without
 * this guard a fresh clone builds a *green* bundle that silently lacks
 * base-proj, and `project.new` fails at runtime with no build error.
 *
 * Fail loud instead. See README.md.
 */
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const required = [
  "plugin/kwik/base-proj/Solar2D",
  "plugin/kwik/base-proj/Photoshop/book",
  "plugin/kwik/base-proj/Solar2D/lua_modules/kwiksher/resources/template",
];

const missing = required.filter((rel) => !existsSync(join(root, rel)));

if (missing.length > 0) {
  console.error("");
  console.error("plugin/kwik/base-proj/ is missing or incomplete:");
  for (const rel of missing) console.error(`  - ${rel}`);
  console.error("");
  console.error("It is generated, not tracked. Materialise it first:");
  console.error("");
  console.error("  # point at a kwik5-project-template checkout (default ~/GitHub/kwik5-project-template)");
  console.error("  ./copy_photoshop.sh && ./copy_solar2d.sh");
  console.error("");
  console.error("Override with KWIK5_TEMPLATE_DIR / KWIK5_TEMPLATE_SOLAR2D / KWIK5_TEMPLATE_RESOURCE_DIR.");
  console.error("");
  process.exit(1);
}
