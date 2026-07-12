// `spawnrun init` — drop a .spawnrun.json (from defaults) into the current repo.
import { writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { ok, warn, die } from "../lib/ui.mjs";
import { DEFAULTS, CONFIG_FILENAME } from "../lib/config.mjs";

export function init() {
  const path = resolve(process.cwd(), CONFIG_FILENAME);
  if (existsSync(path)) {
    warn(`${CONFIG_FILENAME} already exists — leaving it untouched`);
    return;
  }
  const { _source, ...clean } = DEFAULTS; // _source is runtime-only
  writeFileSync(path, JSON.stringify(clean, null, 2) + "\n");
  ok(`wrote ${CONFIG_FILENAME} — edit kill criteria, egress allowlist, and openPR to taste`);
}
