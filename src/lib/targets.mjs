// Execution targets: run the SAME spawnrun command locally, on a remote host
// (ssh), or inside any VM/container via a generic command template (exec).
// No vendor SDKs — the exec driver shells out to whatever CLI you already have
// (docker, e2b, flyctl, daytona, …), so adding a provider is config, not code.
import { spawnSync } from "node:child_process";
import { die } from "./ui.mjs";

// POSIX single-quote escaping so args survive an ssh/sh -c hop intact.
export function shellQuote(s) {
  return `'${String(s).replaceAll("'", `'\\''`)}'`;
}

// Drop target-selection tokens from the raw arg list so the inner (on-target)
// invocation doesn't recurse. Handles "--flag value" and "--flag=value".
const TARGET_FLAGS = new Set(["--target", "--ssh-host", "--remote-dir", "--exec-template"]);
export function filterTargetFlags(rest) {
  const out = [];
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (TARGET_FLAGS.has(a)) {
      i++; // skip its value
      continue;
    }
    if ([...TARGET_FLAGS].some((f) => a.startsWith(f + "="))) continue;
    out.push(a);
  }
  return out;
}

// The command to run ON the target. Force --target local so it never re-dispatches.
export function buildInnerArgv(cmd, filteredRest) {
  return ["spawnrun", cmd, ...filteredRest, "--target", "local"];
}

export function buildSshCommand({ host, dir, innerStr }) {
  const remote = dir ? `cd ${shellQuote(dir)} && ${innerStr}` : innerStr;
  return ["ssh", [host, remote]];
}

export function buildExecCommand({ template, innerStr }) {
  return ["sh", ["-c", template.replaceAll("{CMD}", innerStr)]];
}

// Re-dispatch this invocation to the configured target. Returns an exit code.
export function dispatchToTarget(cmd, rest, config) {
  const filtered = filterTargetFlags(rest);
  const innerStr = buildInnerArgv(cmd, filtered).map(shellQuote).join(" ");

  let bin, args;
  if (config.target === "ssh") {
    const host = config.sshHost || config.ssh?.host;
    if (!host) die('target "ssh" needs --ssh-host <host> (or "ssh": {"host": …} in .spawnrun.json)');
    [bin, args] = buildSshCommand({ host, dir: config.remoteDir || config.ssh?.dir, innerStr });
  } else if (config.target === "exec") {
    const template = config.execTemplate;
    if (!template) die('target "exec" needs --exec-template "<cmd with {CMD}>" (or execTemplate in config)');
    if (!template.includes("{CMD}")) die('exec template must contain the {CMD} placeholder');
    [bin, args] = buildExecCommand({ template, innerStr });
  } else {
    die(`unknown target: ${config.target} (expected local | ssh | exec)`);
  }

  const r = spawnSync(bin, args, { stdio: "inherit" });
  return r.status ?? 1;
}
