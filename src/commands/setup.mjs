// `spawnrun setup` — one-time, idempotent. Installs isolation + pins subscription billing.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { ok, warn, bad, step } from "../lib/ui.mjs";
import { hasSrt } from "../lib/srt.mjs";
import {
  hasDocker,
  imageExists,
  buildImage,
  expandHome,
  DEFAULT_IMAGE,
  DEFAULT_ENV_FILE,
} from "../lib/container.mjs";
import { apiKeyIsSet, pinSubscriptionAuth, loginMethodStatus } from "../lib/billing.mjs";
import { loadConfig } from "../lib/config.mjs";

const present = (cmd) => {
  const r = spawnSync(cmd, ["--version"], { stdio: "ignore" });
  return !r.error && r.status === 0;
};

export function setup(config = loadConfig()) {
  step("spawnrun setup");
  const container = config.isolation === "container";

  // Prereqs
  present("node") ? ok(`node ${process.version}`) : bad("node not found — install Node.js ≥18");
  present("gh") ? ok("gh present") : warn("gh not found — needed only for --pr loops");
  if (!container) {
    present("claude") ? ok("claude CLI present") : warn("claude CLI not on PATH — install Claude Code");
  }

  // Billing pin (host settings — matters for the srt backend; harmless otherwise)
  if (apiKeyIsSet()) {
    warn("ANTHROPIC_API_KEY is set — this bills the paid API. Unset it before autonomous runs.");
  } else {
    ok("ANTHROPIC_API_KEY not set (subscription billing safe)");
  }

  if (container) {
    // Container backend: need Docker, the built image, and the OAuth token file.
    if (!hasDocker()) {
      bad("docker not found — install Docker, then re-run `spawnrun setup`");
    } else if (imageExists(config.containerImage || DEFAULT_IMAGE)) {
      ok(`container image ${config.containerImage || DEFAULT_IMAGE} already built`);
    } else {
      warn(`building container image ${config.containerImage || DEFAULT_IMAGE} …`);
      if (buildImage(config.containerImage || DEFAULT_IMAGE)) ok("container image built");
      else bad("docker build failed — check Docker is running");
    }
    const envRaw = config.containerEnvFile || DEFAULT_ENV_FILE;
    if (existsSync(expandHome(envRaw))) {
      ok(`auth file ${envRaw} present`);
    } else {
      warn(`no auth file at ${envRaw} yet. Create it:`);
      console.log("    claude setup-token       # mint a subscription OAuth token");
      console.log(`    printf 'CLAUDE_CODE_OAUTH_TOKEN=%s\\n' "<token>" > ${envRaw} && chmod 600 ${envRaw}`);
    }
  } else {
    // srt backend: install the sandbox runtime + pin subscription auth on host.
    if (hasSrt()) {
      ok("srt already installed");
    } else {
      warn("installing @anthropic-ai/sandbox-runtime (experimental) …");
      const r = spawnSync("npm", ["install", "-g", "@anthropic-ai/sandbox-runtime"], { stdio: "inherit" });
      if (r.status === 0) ok("srt installed");
      else bad("srt install failed. If it's an npm cache perms error: sudo chown -R $(id -u):$(id -g) ~/.npm");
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
  }

  console.log();
  step("next:");
  console.log("  spawnrun doctor                         # confirm it's safe");
  console.log('  spawnrun run "fix the failing tests"    # one bounded isolated run');
  console.log('  spawnrun loop "<goal>" --pr             # bounded PR-only autonomous loop');
  if (container) console.log("  (add --isolation container, or set \"isolation\": \"container\" in .spawnrun.json)");
}
