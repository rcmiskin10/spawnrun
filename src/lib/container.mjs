// Container isolation backend: run `claude` INSIDE a Docker container as the
// isolation boundary — an alternative to srt-on-host (which is immature on
// Linux; see _planning/2026-07-13-autonomous-agent-substrate-landscape.md).
//
// The bundled image (assets/container) bakes Claude Code in and firewalls egress
// to Anthropic. Auth is the subscription OAuth token passed via --env-file (never
// the paid API key). git push + PR stay on the HOST, so the container needs no
// GitHub token and no GitHub/npm egress. The host cwd is mounted at /repo, so the
// agent's edits land in the working tree the host loop then commits.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { homedir } from "node:os";

export const DEFAULT_IMAGE = "spawnrun-arm";
export const DEFAULT_ENV_FILE = "~/.claude.env";

// assets/container lives two levels up from src/lib/container.mjs.
export function assetsDir() {
  return join(dirname(fileURLToPath(import.meta.url)), "..", "..", "assets", "container");
}

export function expandHome(p) {
  if (!p) return p;
  if (p === "~") return homedir();
  return p.startsWith("~/") ? join(homedir(), p.slice(2)) : p;
}

export function hasDocker() {
  const r = spawnSync("docker", ["--version"], { stdio: "ignore" });
  return !r.error && r.status === 0;
}

export function imageExists(image = DEFAULT_IMAGE) {
  const r = spawnSync("docker", ["image", "inspect", image], { stdio: "ignore" });
  return !r.error && r.status === 0;
}

export function buildImage(image = DEFAULT_IMAGE, { stdio = "inherit" } = {}) {
  const r = spawnSync("docker", ["build", "-t", image, assetsDir()], { stdio });
  return r.status === 0;
}

// Build the `docker run …` argv that runs claude in the locked container against
// the mounted working dir. Mirrors the proven arm: NET_ADMIN for the firewall,
// --env-file for the OAuth token (paid API key never forwarded), cwd at /repo,
// non-root via the entrypoint's gosu drop to the host uid:gid.
export function buildContainerRunArgv({
  image = DEFAULT_IMAGE,
  envFile,
  cwd,
  task,
  maxTurns,
  uid,
  gid,
  allowDomains = [],
}) {
  const args = [
    "run",
    "--rm",
    "--cap-add=NET_ADMIN",
    "--cap-add=NET_RAW",
    "--env-file",
    envFile,
    "-e",
    `RUN_AS=${uid}:${gid}`,
    "-e",
    "AGENT_HOME=/tmp/spawnrun-home",
    "-v",
    `${cwd}:/repo`,
    "-w",
    "/repo",
  ];
  if (allowDomains.length) {
    args.push("-e", `SPAWNRUN_ALLOW_DOMAINS=${allowDomains.join(" ")}`);
  }
  args.push(
    image,
    "claude",
    "--dangerously-skip-permissions",
    "--max-turns",
    String(maxTurns),
    "-p",
    task,
  );
  return args;
}
