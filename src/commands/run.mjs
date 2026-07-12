// `spawnrun run "<task>"` — a single bounded, sandboxed, subscription-billed run.
import { spawnSync } from "node:child_process";
import { step, die, dim } from "../lib/ui.mjs";
import { hasSrt, writeSrtSettings, buildSandboxedClaudeArgv } from "../lib/srt.mjs";
import { assertSubscriptionOrThrow } from "../lib/billing.mjs";

// Returns { status, stdout } — stdout captured only when opts.capture is true.
export function runOnce(task, config, opts = {}) {
  if (!hasSrt()) die("srt not installed — run `spawnrun setup` (isolation is required).");

  const childEnv = { ...process.env };
  try {
    assertSubscriptionOrThrow(config, childEnv);
  } catch (e) {
    die(e.message);
  }

  const cwd = opts.cwd || process.cwd();
  const settingsFile = writeSrtSettings(config, cwd);
  const argv = buildSandboxedClaudeArgv({ settingsFile, task, maxTurns: config.maxTurns });

  const r = spawnSync("srt", argv, {
    cwd,
    env: childEnv,
    encoding: "utf8",
    stdio: opts.capture ? ["ignore", "pipe", "inherit"] : "inherit",
  });
  return { status: r.status ?? 1, stdout: r.stdout || "" };
}

export function run(task, config) {
  if (!task) die('usage: spawnrun run "<task>"');
  step(`sandboxed run — max-turns=${config.maxTurns}, egress allowlist:`);
  console.log(dim("  " + config.allowedDomains.join(", ")));
  console.log(dim("  billing: subscription (ANTHROPIC_API_KEY scrubbed from child)"));
  const { status } = runOnce(task, config);
  process.exit(status);
}
