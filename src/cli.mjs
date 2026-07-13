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
  --isolation <name>    how claude is isolated: srt (default) | container
  --container-image <t> container: image name (default spawnrun-arm; auto-built)
  --container-env-file <p>  container: file holding CLAUDE_CODE_OAUTH_TOKEN (default ~/.claude.env)
  --target <name>       where run/loop execute: local (default) | ssh | exec
  --ssh-host <host>     target ssh: remote host (e.g. you@box; Tailscale name ok)
  --remote-dir <dir>    target ssh: working dir on the remote
  --exec-template <t>   target exec: command template containing {CMD}
  --allow-api-billing   permit running with ANTHROPIC_API_KEY set (paid API) — off by default
  -h, --help            this help
  -v, --version         version

${bold("SAFE BY DEFAULT")}
  • isolates Claude Code — srt OS-isolation (default) or a Docker container — with deny-by-default egress
  • refuses to run if ANTHROPIC_API_KEY is set (would bill paid API) unless --allow-api-billing
  • the loop works on its own branch, commits each iteration, and never touches your base branch

${bold("CONTAINER ISOLATION (Linux)")}  --isolation container
  runs claude inside a throwaway Docker container (the boundary), egress firewalled
  to Anthropic-only; auth is your subscription via ~/.claude.env (CLAUDE_CODE_OAUTH_TOKEN
  from \`claude setup-token\`). git push + PR run on the host — no GitHub token in the container.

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
    else if (a === "--isolation") flags.isolation = argv[++i];
    else if (a === "--container-image") flags.containerImage = argv[++i];
    else if (a === "--container-env-file") flags.containerEnvFile = argv[++i];
    else if (a === "--target") flags.target = argv[++i];
    else if (a === "--ssh-host") flags.sshHost = argv[++i];
    else if (a === "--remote-dir") flags.remoteDir = argv[++i];
    else if (a === "--exec-template") flags.execTemplate = argv[++i];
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

  // Target re-dispatch: run/loop can execute on a remote host (ssh) or inside a
  // VM/container (exec). Everything else stays local.
  if ((cmd === "run" || cmd === "loop") && config.target && config.target !== "local") {
    const { dispatchToTarget } = await import("./lib/targets.mjs");
    process.exit(dispatchToTarget(cmd, rest, config));
  }

  switch (cmd) {
    case "setup":
      (await import("./commands/setup.mjs")).setup(config);
      break;
    case "doctor":
      (await import("./commands/doctor.mjs")).doctor(config);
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
