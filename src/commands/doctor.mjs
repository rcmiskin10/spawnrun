// `spawnrun doctor` — diagnose whether autonomous runs are safe here.
// Exit 0 = safe, non-zero = at least one blocking problem.
import { spawnSync } from "node:child_process";
import { ok, warn, bad, step, dim } from "../lib/ui.mjs";
import { apiKeyIsSet, loginMethodStatus } from "../lib/billing.mjs";
import { hasSrt } from "../lib/srt.mjs";
import { isGitRepo, hasGh } from "../lib/git.mjs";
import { loadConfig } from "../lib/config.mjs";

const present = (cmd) => {
  const r = spawnSync(cmd, ["--version"], { stdio: "ignore" });
  return !r.error && r.status === 0;
};

export function doctor() {
  step("spawnrun doctor");
  let blocking = 0;

  // Billing (the guarantee).
  if (apiKeyIsSet()) {
    bad("ANTHROPIC_API_KEY is set — runs would bill the paid API, not your subscription");
    blocking++;
  } else {
    ok("ANTHROPIC_API_KEY not set (subscription billing safe)");
  }
  const lm = loginMethodStatus();
  if (lm === "claudeai") ok("forceLoginMethod pinned to claudeai");
  else if (lm === "no-settings-file") warn("no ~/.claude/settings.json yet — run `spawnrun setup`");
  else warn(`forceLoginMethod not pinned (${lm ?? "unset"}) — run \`spawnrun setup\` to pin subscription auth`);

  // Isolation.
  if (hasSrt()) ok("srt (sandbox runtime) installed");
  else {
    bad("srt not installed — run `spawnrun setup` (isolation is required for autonomous runs)");
    blocking++;
  }

  // Tooling.
  present("claude") ? ok("claude CLI present") : (bad("claude CLI not found"), blocking++);
  present("node") ? ok(`node ${process.version}`) : warn("node not detected");
  hasGh() ? ok("gh present (needed for --pr loops)") : warn("gh not found — needed only for PR output");
  isGitRepo() ? ok("inside a git repo") : warn("not in a git repo — `spawnrun loop` needs one");

  const cfg = loadConfig();
  console.log(dim(`  config: ${cfg._source}`));

  console.log();
  if (blocking === 0) {
    ok("safe to run autonomously");
    process.exit(0);
  }
  bad(`${blocking} blocking issue(s) — fix with \`spawnrun setup\` then re-run \`spawnrun doctor\``);
  process.exit(1);
}
