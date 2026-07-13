// `spawnrun doctor` — diagnose whether autonomous runs are safe here.
// Exit 0 = safe, non-zero = at least one blocking problem.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { ok, warn, bad, step, dim } from "../lib/ui.mjs";
import { apiKeyIsSet, loginMethodStatus } from "../lib/billing.mjs";
import { hasSrt } from "../lib/srt.mjs";
import {
  hasDocker,
  imageExists,
  expandHome,
  DEFAULT_IMAGE,
  DEFAULT_ENV_FILE,
} from "../lib/container.mjs";
import { isGitRepo, hasGh } from "../lib/git.mjs";
import { loadConfig } from "../lib/config.mjs";

const present = (cmd) => {
  const r = spawnSync(cmd, ["--version"], { stdio: "ignore" });
  return !r.error && r.status === 0;
};

export function doctor(cfg = loadConfig()) {
  step("spawnrun doctor");
  const container = cfg.isolation === "container";
  let blocking = 0;

  // Billing (the guarantee) — applies to both backends.
  if (apiKeyIsSet()) {
    bad("ANTHROPIC_API_KEY is set — runs would bill the paid API, not your subscription");
    blocking++;
  } else {
    ok("ANTHROPIC_API_KEY not set (subscription billing safe)");
  }

  if (container) {
    // Container backend: docker + built image + subscription token file.
    if (hasDocker()) ok("docker present (container isolation)");
    else {
      bad("docker not found — container isolation needs Docker installed");
      blocking++;
    }
    const image = cfg.containerImage || DEFAULT_IMAGE;
    imageExists(image)
      ? ok(`container image ${image} built`)
      : warn(`container image ${image} not built yet — \`spawnrun setup\` (or first run) builds it`);
    const envFileRaw = cfg.containerEnvFile || DEFAULT_ENV_FILE;
    if (existsSync(expandHome(envFileRaw))) ok(`auth file ${envFileRaw} present (CLAUDE_CODE_OAUTH_TOKEN)`);
    else {
      bad(`auth file ${envFileRaw} missing — run \`claude setup-token\` and write CLAUDE_CODE_OAUTH_TOKEN into it`);
      blocking++;
    }
    // claude runs INSIDE the container, so it need not be on the host PATH.
  } else {
    // srt backend: host isolation + subscription-auth pin + host claude.
    const lm = loginMethodStatus();
    if (lm === "claudeai") ok("forceLoginMethod pinned to claudeai");
    else if (lm === "no-settings-file") warn("no ~/.claude/settings.json yet — run `spawnrun setup`");
    else warn(`forceLoginMethod not pinned (${lm ?? "unset"}) — run \`spawnrun setup\` to pin subscription auth`);

    if (hasSrt()) ok("srt (sandbox runtime) installed");
    else {
      bad("srt not installed — run `spawnrun setup` (isolation is required for autonomous runs)");
      blocking++;
    }
    present("claude") ? ok("claude CLI present") : (bad("claude CLI not found"), blocking++);
  }

  // Tooling shared by both backends.
  present("node") ? ok(`node ${process.version}`) : warn("node not detected");
  hasGh() ? ok("gh present (needed for --pr loops)") : warn("gh not found — needed only for PR output");
  isGitRepo() ? ok("inside a git repo") : warn("not in a git repo — `spawnrun loop` needs one");

  console.log(dim(`  isolation: ${cfg.isolation} · config: ${cfg._source}`));

  console.log();
  if (blocking === 0) {
    ok("safe to run autonomously");
    process.exit(0);
  }
  bad(`${blocking} blocking issue(s) — fix with \`spawnrun setup\` then re-run \`spawnrun doctor\``);
  process.exit(1);
}
