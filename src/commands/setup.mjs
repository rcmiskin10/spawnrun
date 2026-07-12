// `spawnrun setup` — one-time, idempotent. Installs isolation + pins subscription billing.
import { spawnSync } from "node:child_process";
import { ok, warn, bad, step } from "../lib/ui.mjs";
import { hasSrt } from "../lib/srt.mjs";
import { apiKeyIsSet, pinSubscriptionAuth, loginMethodStatus } from "../lib/billing.mjs";

const present = (cmd) => {
  const r = spawnSync(cmd, ["--version"], { stdio: "ignore" });
  return !r.error && r.status === 0;
};

export function setup() {
  step("spawnrun setup");

  // Prereqs
  present("node") ? ok(`node ${process.version}`) : bad("node not found — install Node.js ≥18");
  present("claude") ? ok("claude CLI present") : warn("claude CLI not on PATH — install Claude Code");
  present("gh") ? ok("gh present") : warn("gh not found — needed only for --pr loops");

  // Isolation runtime
  if (hasSrt()) {
    ok("srt already installed");
  } else {
    warn("installing @anthropic-ai/sandbox-runtime (experimental) …");
    const r = spawnSync("npm", ["install", "-g", "@anthropic-ai/sandbox-runtime"], {
      stdio: "inherit",
    });
    if (r.status === 0) ok("srt installed");
    else bad("srt install failed. If it's an npm cache perms error: sudo chown -R $(id -u):$(id -g) ~/.npm");
  }

  // Billing pin
  if (apiKeyIsSet()) {
    warn("ANTHROPIC_API_KEY is set — this bills the paid API. Unset it before autonomous runs.");
  } else {
    ok("ANTHROPIC_API_KEY not set (subscription billing safe)");
  }
  const lm = loginMethodStatus();
  if (lm === "no-settings-file") {
    warn("no ~/.claude/settings.json yet — run `claude` once to create it, then re-run `spawnrun setup`");
  } else if (lm === "claudeai") {
    ok("forceLoginMethod already pinned to claudeai");
  } else {
    pinSubscriptionAuth();
    ok("pinned forceLoginMethod=claudeai (subscription OAuth enforced)");
  }

  console.log();
  step("next:");
  console.log("  spawnrun doctor                         # confirm it's safe");
  console.log('  spawnrun run "fix the failing tests"    # one bounded sandboxed run');
  console.log('  spawnrun loop "<goal>" --pr             # bounded PR-only autonomous loop');
}
