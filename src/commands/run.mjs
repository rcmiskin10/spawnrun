// `spawnrun run "<task>"` — a single bounded, isolated, subscription-billed run.
// Two isolation backends, same guarantees: "srt" (host OS-isolation, default) or
// "container" (claude runs inside a Docker container as the boundary).
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { step, die, dim } from "../lib/ui.mjs";
import { hasSrt, writeSrtSettings, buildSandboxedClaudeArgv } from "../lib/srt.mjs";
import {
  hasDocker,
  imageExists,
  buildImage,
  buildContainerRunArgv,
  expandHome,
  DEFAULT_IMAGE,
  DEFAULT_ENV_FILE,
} from "../lib/container.mjs";
import { assertSubscriptionOrThrow } from "../lib/billing.mjs";

// Returns { status, stdout } — stdout captured only when opts.capture is true.
export function runOnce(task, config, opts = {}) {
  const childEnv = { ...process.env };
  try {
    assertSubscriptionOrThrow(config, childEnv);
  } catch (e) {
    die(e.message);
  }

  const cwd = opts.cwd || process.cwd();
  const capture = opts.capture ? ["ignore", "pipe", "inherit"] : "inherit";

  if (config.isolation === "container") {
    if (!hasDocker()) die("docker not found — `--isolation container` needs Docker installed.");
    const image = config.containerImage || DEFAULT_IMAGE;
    if (!imageExists(image)) {
      step(`building container image ${image} (first run only)…`);
      if (!buildImage(image)) die(`docker build failed for image ${image}.`);
    }
    const envFile = expandHome(config.containerEnvFile || DEFAULT_ENV_FILE);
    if (!existsSync(envFile)) {
      die(
        `container auth file not found: ${envFile}\n` +
          "  Create it: run `claude setup-token`, then write\n" +
          `  CLAUDE_CODE_OAUTH_TOKEN=<token> into ${envFile} (chmod 600).`,
      );
    }
    const uid = typeof process.getuid === "function" ? process.getuid() : 1000;
    const gid = typeof process.getgid === "function" ? process.getgid() : 1000;
    const argv = buildContainerRunArgv({
      image,
      envFile,
      cwd,
      task,
      maxTurns: config.maxTurns,
      uid,
      gid,
      allowDomains: config.containerAllowDomains || [],
    });
    // No host env forwarded — auth comes only from --env-file, so the paid API
    // key cannot leak into the container.
    const r = spawnSync("docker", argv, { cwd, encoding: "utf8", stdio: capture });
    return { status: r.status ?? 1, stdout: r.stdout || "" };
  }

  // Default: srt host isolation.
  if (!hasSrt()) die("srt not installed — run `spawnrun setup` (isolation is required).");
  const settingsFile = writeSrtSettings(config, cwd);
  const argv = buildSandboxedClaudeArgv({ settingsFile, task, maxTurns: config.maxTurns });
  const r = spawnSync("srt", argv, { cwd, env: childEnv, encoding: "utf8", stdio: capture });
  return { status: r.status ?? 1, stdout: r.stdout || "" };
}

export function run(task, config) {
  if (!task) die('usage: spawnrun run "<task>"');
  if (config.isolation === "container") {
    step(`container run — image=${config.containerImage || DEFAULT_IMAGE}, max-turns=${config.maxTurns}`);
    console.log(dim("  egress: Anthropic-only (firewalled in-container)"));
    console.log(
      dim("  billing: subscription via CLAUDE_CODE_OAUTH_TOKEN (--env-file); paid API key never forwarded"),
    );
  } else {
    step(`sandboxed run — max-turns=${config.maxTurns}, egress allowlist:`);
    console.log(dim("  " + config.allowedDomains.join(", ")));
    console.log(dim("  billing: subscription (ANTHROPIC_API_KEY scrubbed from child)"));
  }
  const { status } = runOnce(task, config);
  process.exit(status);
}
