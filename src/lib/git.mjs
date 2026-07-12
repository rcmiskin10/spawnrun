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

export function commitAll(message) {
  git(["add", "-A"]);
  return git(["commit", "-m", message]).status === 0;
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
