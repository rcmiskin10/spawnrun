// `spawnrun schedule "<goal>" --cron "<expr>"` — run a bounded loop on a schedule.
//
// Best for a cloud VM (cron fires reliably there). On a laptop, sleep suspends
// cron — so this warns and suggests caffeinate / a VM. Prints the crontab line
// by default; --install appends it to your user crontab (idempotently).
import { spawnSync } from "node:child_process";
import { step, ok, warn, dim, die } from "../lib/ui.mjs";

function which(cmd) {
  const r = spawnSync("command", ["-v", cmd], { shell: true, encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
}

// Build the shell command the scheduler will run. Absolute paths so cron's bare
// environment resolves everything.
function buildJobCommand({ goal, repoDir, spawnrunBin, openPR, logFile, config = {} }) {
  const pr = openPR ? " --pr" : "";
  let iso = "";
  if (config.isolation === "container") {
    iso = " --isolation container";
    if (config.containerImage && config.containerImage !== "spawnrun-arm")
      iso += ` --container-image ${JSON.stringify(config.containerImage)}`;
    if (config.containerEnvFile && config.containerEnvFile !== "~/.claude.env")
      iso += ` --container-env-file ${JSON.stringify(config.containerEnvFile)}`;
  }
  return `cd ${repoDir} && ${spawnrunBin} loop ${JSON.stringify(goal)}${pr}${iso} >> ${logFile} 2>&1`;
}

export function schedule(goal, config, flags) {
  if (!goal) die('usage: spawnrun schedule "<goal>" --cron "0 2 * * *" [--pr] [--install]');
  const cron = flags.cron;
  if (!cron) die('missing --cron "<expr>" (e.g. --cron "0 2 * * *" for 2am daily)');

  const repoDir = process.cwd();
  const spawnrunBin = which("spawnrun") || `node ${process.argv[1]}`;
  const logFile = `${repoDir}/.spawnrun-cron.log`;
  const job = buildJobCommand({ goal, repoDir, spawnrunBin, openPR: config.openPR, logFile, config });
  const line = `${cron} ${job}`;

  step(`schedule — goal: ${goal}`);
  console.log(dim(`  cron: ${cron}   pr: ${config.openPR}   log: ${logFile}`));

  if (process.platform === "darwin") {
    warn("macOS: sleep suspends cron — a scheduled run won't fire while the lid is closed.");
    warn("Run on a cloud VM, or keep the Mac awake (e.g. `caffeinate -s`), for reliable timing.");
  }

  if (!flags.install) {
    console.log("\nAdd this line to your crontab (`crontab -e`):\n");
    console.log("  " + line + "\n");
    console.log(dim("  or re-run with --install to append it automatically."));
    return;
  }

  // --install: append idempotently to the user crontab.
  const existing = spawnSync("crontab", ["-l"], { encoding: "utf8" });
  const current = existing.status === 0 ? existing.stdout : "";
  if (current.includes(job)) {
    ok("this job is already in your crontab — nothing to do");
    return;
  }
  const next = (current.endsWith("\n") || current === "" ? current : current + "\n") + line + "\n";
  const put = spawnSync("crontab", ["-"], { input: next });
  if (put.status === 0) ok(`installed cron job (runs: ${cron}). Remove with \`crontab -e\`.`);
  else die("could not write crontab — add the line manually (printed above).");
}
