// srt (@anthropic-ai/sandbox-runtime) integration: whole-process OS isolation
// with a deny-by-default network allowlist. This is the isolation boundary
// Anthropic requires for --dangerously-skip-permissions.
import { spawnSync } from "node:child_process";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function hasSrt() {
  const r = spawnSync("srt", ["--version"], { stdio: "ignore" });
  // ENOENT (binary missing) -> r.error set, r.status null. Present -> status 0.
  return !r.error && r.status === 0;
}

// Write a per-invocation srt settings file scoped to this run.
export function writeSrtSettings(config, cwd) {
  const dir = mkdtempSync(join(tmpdir(), "spawnrun-"));
  const file = join(dir, "srt-settings.json");
  // srt v1.x expects all four filesystem arrays present. Reads default to
  // allow-all except denyRead (secrets); ~/.claude stays readable so OAuth works.
  const settings = {
    network: { allowedDomains: config.allowedDomains, deniedDomains: [] },
    filesystem: {
      denyRead: config.denyRead,
      allowRead: [],
      allowWrite: [cwd, tmpdir(), join(process.env.HOME || "", ".claude")],
      denyWrite: config.denyWrite,
    },
  };
  writeFileSync(file, JSON.stringify(settings, null, 2));
  return file;
}

// Build the argv that runs `claude` under srt isolation, bounded and headless.
// When srt is unavailable we surface that as an explicit error rather than
// silently running unsandboxed.
export function buildSandboxedClaudeArgv({ settingsFile, task, maxTurns }) {
  // srt's contract is `srt [flags] <command> [args...]` — the child command and
  // its (possibly dashed) args follow directly, with NO `--` separator. srt stops
  // parsing its own flags at the first non-flag token (the `claude` command).
  return [
    "--settings",
    settingsFile,
    "claude",
    "--dangerously-skip-permissions",
    "--max-turns",
    String(maxTurns),
    "-p",
    task,
  ];
}
