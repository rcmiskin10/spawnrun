#!/usr/bin/env node
// spawnrun — safe-by-default autonomous Claude Code. Zero build, zero runtime deps.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadConfig } from "./lib/config.mjs";
import { bold, dim, die } from "./lib/ui.mjs";

const __dir = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(join(__dir, "..", "package.json"), "utf8"));

const HELP = `${bold("spawnrun")} v${pkg.version} — safe-by-default autonomous Claude Code

${bold("USAGE")}
  spawnrun <command> [args] [flags]

${bold("COMMANDS")}
  setup                 install isolation (srt) + pin subscription billing (idempotent)
  doctor                check auth/billing/isolation are safe; exit non-zero if not
  run "<task>"          one bounded, sandboxed, subscription-billed run
  loop "<goal>"         bounded PR-only autonomous loop (ralph pattern; never merges)
  schedule "<goal>"     print/install a cron entry that runs a bounded loop (best on a VM)
  init                  write a .spawnrun.json config into the current repo

${bold("FLAGS")} (override .spawnrun.json / defaults)
  --max-iterations N    loop pass cap (default 8)
  --error-threshold N   consecutive failures before stopping (default 3)
  --max-turns N         per-run Claude Code turn cap (default 30)
  --pr                  loop: push + open a PR at the end (never merges)
  --cron "<expr>"       schedule: cron expression (e.g. "0 2 * * *")
  --install             schedule: append the cron entry to your crontab
  --allow-api-billing   permit running with ANTHROPIC_API_KEY set (paid API) — off by default
  -h, --help            this help
  -v, --version         version

${bold("SAFE BY DEFAULT")}
  • runs Claude Code only inside srt OS-isolation with a deny-by-default egress allowlist
  • refuses to run if ANTHROPIC_API_KEY is set (would bill paid API) unless --allow-api-billing
  • the loop works on its own branch, commits each iteration, and never touches your base branch

${dim("docs: README.md · config: .spawnrun.json (see `spawnrun init`)")}`;

function parseFlags(argv) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--pr") flags.openPR = true;
    else if (a === "--install") flags.install = true;
    else if (a === "--allow-api-billing") flags.allowApiBilling = true;
    else if (a === "--cron") flags.cron = argv[++i];
    else if (a === "--max-iterations") flags.maxIterations = Number(argv[++i]);
    else if (a === "--error-threshold") flags.errorThreshold = Number(argv[++i]);
    else if (a === "--max-turns") flags.maxTurns = Number(argv[++i]);
    else positional.push(a);
  }
  return { flags, positional };
}

async function main() {
  const [, , cmd, ...rest] = process.argv;

  if (!cmd || cmd === "-h" || cmd === "--help" || cmd === "help") {
    console.log(HELP);
    return;
  }
  if (cmd === "-v" || cmd === "--version") {
    console.log(pkg.version);
    return;
  }

  const { flags, positional } = parseFlags(rest);

  // Config overlay: defaults < .spawnrun.json < CLI flags.
  let config;
  try {
    config = { ...loadConfig(), ...flags };
  } catch (e) {
    die(e.message);
  }

  switch (cmd) {
    case "setup":
      (await import("./commands/setup.mjs")).setup();
      break;
    case "doctor":
      (await import("./commands/doctor.mjs")).doctor();
      break;
    case "init":
      (await import("./commands/init.mjs")).init();
      break;
    case "run":
      (await import("./commands/run.mjs")).run(positional.join(" "), config);
      break;
    case "loop":
      (await import("./commands/loop.mjs")).loop(positional.join(" "), config, flags);
      break;
    case "schedule":
      (await import("./commands/schedule.mjs")).schedule(positional.join(" "), config, flags);
      break;
    default:
      die(`unknown command: ${cmd}\nRun \`spawnrun --help\`.`);
  }
}

main().catch((e) => die(e?.stack || String(e)));
