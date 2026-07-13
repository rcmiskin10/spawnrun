// Config: defaults + per-repo .spawnrun.json overlay.
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

export const DEFAULTS = {
  // Autonomous-loop kill criteria — the safety envelope.
  maxIterations: 8, // hard cap on loop passes
  errorThreshold: 3, // consecutive failed passes before giving up
  maxTurns: 30, // per-pass Claude Code turn cap (bounds a single run)

  // Isolation backend. "srt" = host OS-isolation (bubblewrap/Seatbelt, default).
  // "container" = run claude inside a Docker container as the boundary (Linux
  // VMs where srt-on-host is painful; see the July-2026 substrate landscape doc).
  isolation: "srt",
  containerImage: "spawnrun-arm", // built from assets/container on setup / first run
  containerEnvFile: "~/.claude.env", // must hold CLAUDE_CODE_OAUTH_TOKEN=… (subscription)
  containerAllowDomains: [], // extra egress hosts beyond Anthropic, e.g. if a task needs npm

  // Isolation / egress (srt backend). Deny-by-default: only these domains are reachable.
  allowedDomains: [
    "api.anthropic.com",
    "claude.ai",
    "*.anthropic.com",
    "registry.npmjs.org",
    "*.npmjs.org",
    "github.com",
    "*.github.com",
    "objects.githubusercontent.com",
    "codeload.github.com",
  ],
  denyWrite: [".env", ".env.local", ".env.production", "~/.ssh", "~/.aws"],
  // Secrets the agent should never read/exfiltrate. NOT ~/.claude (holds the
  // OAuth creds Claude Code needs). Reads are otherwise allow-all.
  denyRead: ["~/.ssh", "~/.aws"],

  // Output discipline.
  branchPrefix: "spawnrun/", // loop always works on its own branch, never main
  openPR: false, // when true, loop pushes + opens a PR at the end (never merges)
  doneSentinel: "<SPAWNRUN_DONE>", // agent prints this exact token when the goal is complete

  // Billing guarantee.
  allowApiBilling: false, // when false, refuse to run if ANTHROPIC_API_KEY is set

  // Execution target — WHERE run/loop execute. Swap without changing commands.
  //   "local" (default): srt on this machine.
  //   "ssh":  re-dispatch to a remote box; set sshHost + (optional) remoteDir.
  //   "exec": run inside any VM/container via a command template with {CMD},
  //           e.g. "docker run --rm -v $PWD:/w -w /w my-img {CMD}". No vendor SDK.
  target: "local",
  sshHost: null, // e.g. "you@hetzner-box" (Tailscale name works)
  remoteDir: null, // working dir on the remote (defaults to the ssh login dir)
  execTemplate: null, // must contain {CMD}
};

export const CONFIG_FILENAME = ".spawnrun.json";

export function loadConfig(cwd = process.cwd()) {
  const path = resolve(cwd, CONFIG_FILENAME);
  if (!existsSync(path)) return { ...DEFAULTS, _source: "defaults" };
  try {
    const user = JSON.parse(readFileSync(path, "utf8"));
    return { ...DEFAULTS, ...user, _source: path };
  } catch (e) {
    throw new Error(`could not parse ${path}: ${e.message}`);
  }
}
