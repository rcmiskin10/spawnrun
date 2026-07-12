// Billing guarantee: keep autonomous runs on the Claude subscription (OAuth),
// never silently on the paid per-token API.
//
// Two facts this enforces (verified against Anthropic docs, July 2026):
//   1. ANTHROPIC_API_KEY takes precedence over subscription OAuth — if set, you
//      are billed per-token. So we refuse to run when it's set (unless the user
//      explicitly opts into API billing).
//   2. forceLoginMethod: "claudeai" in ~/.claude/settings.json pins Claude Code
//      to subscription auth even if a key leaks into the environment later.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";

export function settingsPath() {
  return join(homedir(), ".claude", "settings.json");
}

export function apiKeyIsSet() {
  return Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

// Returns "claudeai" | other | null(=unset) | "no-settings-file".
export function loginMethodStatus() {
  const p = settingsPath();
  if (!existsSync(p)) return "no-settings-file";
  try {
    const s = JSON.parse(readFileSync(p, "utf8"));
    return s.forceLoginMethod ?? null;
  } catch {
    return null;
  }
}

// Idempotently pin forceLoginMethod=claudeai. Preserves all other keys.
export function pinSubscriptionAuth() {
  const p = settingsPath();
  let settings = {};
  if (existsSync(p)) {
    try {
      settings = JSON.parse(readFileSync(p, "utf8"));
    } catch (e) {
      throw new Error(`refusing to edit malformed ${p}: ${e.message}`);
    }
  } else {
    mkdirSync(dirname(p), { recursive: true });
  }
  if (settings.forceLoginMethod === "claudeai") return false; // already pinned
  settings.forceLoginMethod = "claudeai";
  writeFileSync(p, JSON.stringify(settings, null, 2) + "\n");
  return true;
}

// Throw unless it is safe to run on the subscription. Also scrubs the key from
// the child environment we hand to Claude Code.
export function assertSubscriptionOrThrow(config, childEnv) {
  if (apiKeyIsSet() && !config.allowApiBilling) {
    throw new Error(
      "ANTHROPIC_API_KEY (or ANTHROPIC_AUTH_TOKEN) is set — this would bill the paid API, " +
        "not your subscription. Unset it, or pass --allow-api-billing to override.",
    );
  }
  // Belt-and-suspenders: never let the key reach the child unless opted in.
  if (!config.allowApiBilling) {
    delete childEnv.ANTHROPIC_API_KEY;
    delete childEnv.ANTHROPIC_AUTH_TOKEN;
  }
}
