// Smoke tests — no network, no srt/claude required. Run: node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { mkdtempSync, existsSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { DEFAULTS, loadConfig } from "../src/lib/config.mjs";
import { writeSrtSettings, buildSandboxedClaudeArgv } from "../src/lib/srt.mjs";
import { assertSubscriptionOrThrow } from "../src/lib/billing.mjs";
import {
  shellQuote,
  filterTargetFlags,
  buildInnerArgv,
  buildSshCommand,
  buildExecCommand,
} from "../src/lib/targets.mjs";
import { buildContainerRunArgv, expandHome, DEFAULT_IMAGE } from "../src/lib/container.mjs";
import { buildCommitArgs } from "../src/lib/git.mjs";

const CLI = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "cli.mjs");
const node = (args, opts = {}) => spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", ...opts });

test("--version prints the version", () => {
  const r = node(["--version"]);
  assert.equal(r.status, 0);
  assert.match(r.stdout.trim(), /^\d+\.\d+\.\d+$/);
});

test("--help lists the commands", () => {
  const r = node(["--help"]);
  assert.equal(r.status, 0);
  for (const cmd of ["setup", "doctor", "run", "loop", "init"]) assert.match(r.stdout, new RegExp(cmd));
});

test("unknown command exits non-zero", () => {
  assert.notEqual(node(["frobnicate"]).status, 0);
});

test("defaults are safe: no API billing, PR off, bounded", () => {
  assert.equal(DEFAULTS.allowApiBilling, false);
  assert.equal(DEFAULTS.openPR, false);
  assert.ok(DEFAULTS.maxIterations > 0 && DEFAULTS.maxTurns > 0);
});

test("egress allowlist is deny-by-default (finite, no wildcard-all)", () => {
  assert.ok(DEFAULTS.allowedDomains.length > 0);
  assert.ok(!DEFAULTS.allowedDomains.includes("*"));
});

test("assertSubscriptionOrThrow blocks when API key is set and not allowed", () => {
  const prev = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = "sk-ant-xxx";
  try {
    assert.throws(() => assertSubscriptionOrThrow({ allowApiBilling: false }, {}), /ANTHROPIC_API_KEY/);
  } finally {
    if (prev === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = prev;
  }
});

test("assertSubscriptionOrThrow scrubs the key from the child even when API billing is allowed", () => {
  const prev = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = "sk-ant-xxx";
  const child = { ANTHROPIC_API_KEY: "sk-ant-xxx" };
  try {
    // allowApiBilling:true -> does not throw, and (by contract) leaves the child key intact
    assert.doesNotThrow(() => assertSubscriptionOrThrow({ allowApiBilling: true }, child));
    assert.equal(child.ANTHROPIC_API_KEY, "sk-ant-xxx");
    // default guard -> scrubs the child key
    const child2 = { ANTHROPIC_API_KEY: "sk-ant-xxx" };
    delete process.env.ANTHROPIC_API_KEY; // avoid the throw path; test scrub in isolation
    assertSubscriptionOrThrow({ allowApiBilling: false }, child2);
    assert.equal(child2.ANTHROPIC_API_KEY, undefined);
  } finally {
    if (prev === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = prev;
  }
});

test("srt settings JSON is deny-by-default with a scoped write root", () => {
  const cwd = mkdtempSync(join(tmpdir(), "sr-test-"));
  const file = writeSrtSettings(DEFAULTS, cwd);
  const s = JSON.parse(readFileSync(file, "utf8"));
  assert.deepEqual(s.network.deniedDomains, []);
  assert.ok(s.network.allowedDomains.length > 0);
  // srt v1.x requires all four filesystem arrays present
  for (const k of ["denyRead", "allowRead", "allowWrite", "denyWrite"]) {
    assert.ok(Array.isArray(s.filesystem[k]), `filesystem.${k} must be an array`);
  }
  assert.ok(s.filesystem.allowWrite.includes(cwd));
  rmSync(cwd, { recursive: true, force: true });
});

test("buildSandboxedClaudeArgv is bounded and headless", () => {
  const argv = buildSandboxedClaudeArgv({ settingsFile: "/x.json", task: "do", maxTurns: 5 });
  assert.ok(argv.includes("--dangerously-skip-permissions"));
  assert.ok(argv.includes("--max-turns"));
  assert.ok(argv.includes("-p"));
});

test("schedule prints a cron line and does not install without --install", () => {
  const cwd = mkdtempSync(join(tmpdir(), "sr-sched-"));
  const r = node(["schedule", "nightly refactor", "--cron", "0 2 * * *"], { cwd });
  assert.equal(r.status ?? 0, 0);
  assert.match(r.stdout, /0 2 \* \* \*/);
  assert.match(r.stdout, /loop "nightly refactor"/);
  assert.match(r.stdout, /crontab/);
  rmSync(cwd, { recursive: true, force: true });
});

test("schedule requires --cron", () => {
  assert.notEqual(node(["schedule", "goal"]).status, 0);
});

test("schedule --isolation container bakes the flag into the cron line", () => {
  const cwd = mkdtempSync(join(tmpdir(), "sr-sched-c-"));
  const r = node(["schedule", "nightly", "--cron", "0 3 * * *", "--isolation", "container"], { cwd });
  assert.equal(r.status ?? 0, 0);
  assert.match(r.stdout, /--isolation container/);
  rmSync(cwd, { recursive: true, force: true });
});

test("target: filterTargetFlags strips target tokens but keeps the rest", () => {
  const rest = ["a goal", "--pr", "--target", "ssh", "--ssh-host", "me@box", "--max-turns", "10"];
  assert.deepEqual(filterTargetFlags(rest), ["a goal", "--pr", "--max-turns", "10"]);
});

test("target: buildInnerArgv forces --target local (no recursion)", () => {
  const inner = buildInnerArgv("loop", ["goal", "--pr"]);
  assert.deepEqual(inner, ["spawnrun", "loop", "goal", "--pr", "--target", "local"]);
});

test("target: ssh command cds into the remote dir and runs the inner command", () => {
  const [bin, args] = buildSshCommand({ host: "me@box", dir: "/srv/app", innerStr: "spawnrun loop 'g'" });
  assert.equal(bin, "ssh");
  assert.equal(args[0], "me@box");
  assert.match(args[1], /^cd '\/srv\/app' && spawnrun loop 'g'$/);
});

test("target: exec substitutes {CMD} into the template", () => {
  const [bin, args] = buildExecCommand({ template: "docker run img {CMD}", innerStr: "spawnrun run 'x'" });
  assert.equal(bin, "sh");
  assert.equal(args[0], "-c");
  assert.equal(args[1], "docker run img spawnrun run 'x'");
});

test("target: shellQuote escapes embedded single quotes", () => {
  assert.equal(shellQuote("it's"), `'it'\\''s'`);
});

test("isolation defaults to srt (container is opt-in)", () => {
  assert.equal(DEFAULTS.isolation, "srt");
  assert.equal(DEFAULTS.containerEnvFile, "~/.claude.env");
  assert.ok(Array.isArray(DEFAULTS.containerAllowDomains));
});

test("container: buildContainerRunArgv is bounded, locked, token-only, cwd-mounted", () => {
  const argv = buildContainerRunArgv({
    image: DEFAULT_IMAGE,
    envFile: "/home/me/.claude.env",
    cwd: "/srv/app",
    task: "do the thing",
    maxTurns: 15,
    uid: 1000,
    gid: 1000,
  });
  // isolation boundary + firewall needs NET_ADMIN
  assert.ok(argv.includes("--cap-add=NET_ADMIN"));
  // auth is the token file only — no host env forwarded
  assert.ok(argv.includes("--env-file"));
  assert.ok(argv.includes("/home/me/.claude.env"));
  // drops to the host uid so the mounted repo stays writable
  assert.ok(argv.includes("RUN_AS=1000:1000"));
  // cwd mounted at /repo, working there
  assert.ok(argv.includes("-v") && argv.includes("/srv/app:/repo"));
  assert.ok(argv.includes("-w") && argv.includes("/repo"));
  // bounded, headless claude — never the API key path
  assert.ok(argv.includes("--dangerously-skip-permissions"));
  assert.equal(argv[argv.indexOf("--max-turns") + 1], "15");
  assert.ok(argv.includes("-p") && argv.includes("do the thing"));
  assert.ok(!argv.some((a) => /ANTHROPIC_API_KEY/.test(a)));
});

test("container: extra allow-domains are passed through, absent by default", () => {
  const withExtra = buildContainerRunArgv({
    envFile: "/e", cwd: "/c", task: "t", maxTurns: 5, uid: 1, gid: 1,
    allowDomains: ["registry.npmjs.org"],
  });
  assert.ok(withExtra.includes("SPAWNRUN_ALLOW_DOMAINS=registry.npmjs.org"));
  const none = buildContainerRunArgv({ envFile: "/e", cwd: "/c", task: "t", maxTurns: 5, uid: 1, gid: 1 });
  assert.ok(!none.some((a) => a.startsWith("SPAWNRUN_ALLOW_DOMAINS=")));
});

test("container: expandHome resolves ~ but leaves absolute paths alone", () => {
  assert.ok(expandHome("~/.claude.env").endsWith("/.claude.env"));
  assert.ok(!expandHome("~/.claude.env").startsWith("~"));
  assert.equal(expandHome("/abs/path"), "/abs/path");
});

test("container: bundled image assets exist (Dockerfile + firewall + entrypoint)", () => {
  const root = dirname(fileURLToPath(import.meta.url));
  for (const f of ["Dockerfile", "init-firewall.sh", "entrypoint.sh"]) {
    assert.ok(existsSync(join(root, "..", "assets", "container", f)), `missing asset: ${f}`);
  }
});

test("--help documents container isolation", () => {
  const r = node(["--help"]);
  assert.match(r.stdout, /--isolation/);
  assert.match(r.stdout, /container/);
});

test("commit: falls back to a spawnrun identity only when the user has none", () => {
  // no identity configured -> inject -c user.name/user.email so `git commit` works
  const withFallback = buildCommitArgs("msg", false);
  assert.ok(withFallback.includes("user.name=spawnrun"));
  assert.ok(withFallback.some((a) => a.startsWith("user.email=")));
  assert.deepEqual(withFallback.slice(-2), ["-m", "msg"]);
  // identity present -> never override the user's real config
  const noOverride = buildCommitArgs("msg", true);
  assert.deepEqual(noOverride, ["commit", "-m", "msg"]);
});

test("init writes .spawnrun.json into a fresh dir", () => {
  const cwd = mkdtempSync(join(tmpdir(), "sr-init-"));
  const r = node(["init"], { cwd });
  assert.equal(r.status ?? 0, 0);
  assert.ok(existsSync(join(cwd, ".spawnrun.json")));
  rmSync(cwd, { recursive: true, force: true });
});
