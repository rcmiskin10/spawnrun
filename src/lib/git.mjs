// Git helpers for the PR-only output discipline. Thin wrappers over `git`/`gh`.
import { spawnSync } from "node:child_process";

function git(args, opts = {}) {
  return spawnSync("git", args, { encoding: "utf8", ...opts });
}

export function isGitRepo() {
  return git(["rev-parse", "--is-inside-work-tree"]).status === 0;
}

export function currentBranch() {
  const r = git(["rev-parse", "--abbrev-ref", "HEAD"]);
  return r.status === 0 ? r.stdout.trim() : null;
}

export function defaultBranch() {
  // Best-effort: origin/HEAD symref, else main, else master.
  const r = git(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);
  if (r.status === 0) return r.stdout.trim().replace(/^origin\//, "");
  for (const b of ["main", "master"]) {
    if (git(["rev-parse", "--verify", b]).status === 0) return b;
  }
  return "main";
}

export function createBranch(name) {
  return git(["switch", "-c", name]).status === 0;
}

export function hasChanges() {
  return git(["status", "--porcelain"]).stdout.trim().length > 0;
}

// True when a committer identity is configured (repo or global). On a freshly
// provisioned box (e.g. a fresh VM user) it usually isn't, and a bare `git
// commit` then fails with "Please tell me who you are" — which silently produced
// empty branches. We fall back to a spawnrun identity only when none is set.
export function hasGitIdentity() {
  return git(["config", "user.email"]).stdout.trim().length > 0;
}

// Build `git commit` args, injecting a fallback identity iff the user has none.
// Using -c (not `git config`) leaves the user's real config untouched.
export function buildCommitArgs(message, hasIdentity) {
  const id = hasIdentity
    ? []
    : ["-c", "user.name=spawnrun", "-c", "user.email=spawnrun@users.noreply.github.com"];
  return [...id, "commit", "-m", message];
}

export function commitAll(message) {
  git(["add", "-A"]);
  return git(buildCommitArgs(message, hasGitIdentity())).status === 0;
}

export function push(branch) {
  return git(["push", "-u", "origin", branch], { stdio: "inherit" }).status === 0;
}

export function hasGh() {
  const r = spawnSync("gh", ["--version"], { stdio: "ignore" });
  return !r.error && r.status === 0;
}

// Open a PR. NEVER merges — that stays a human decision.
export function openPR({ title, body, base }) {
  const r = spawnSync(
    "gh",
    ["pr", "create", "--title", title, "--body", body, "--base", base],
    { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
  );
  return { ok: r.status === 0, url: (r.stdout || "").trim() };
}
