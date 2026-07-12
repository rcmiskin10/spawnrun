// `spawnrun loop "<goal>"` — bounded, PR-only autonomous loop (the ralph pattern).
//
// Each iteration runs a FRESH-context sandboxed Claude Code pass that reads a
// shared progress file, does the next chunk, and appends what it did. The loop
// stops on ANY of: the done sentinel, the consecutive-error threshold, or the
// max-iteration cap. Output discipline: it works on its own branch, commits
// every iteration, and (with --pr) opens a PR at the end. It NEVER merges and
// NEVER touches the base branch.
import { writeFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { step, ok, warn, bad, dim, die } from "../lib/ui.mjs";
import { runOnce } from "./run.mjs";
import {
  isGitRepo,
  currentBranch,
  defaultBranch,
  createBranch,
  hasChanges,
  commitAll,
  push,
  hasGh,
  openPR,
} from "../lib/git.mjs";

const NOTES_FILE = "SPAWNRUN_NOTES.md";

function iterationPrompt(goal, config, n) {
  const notesPath = join(process.cwd(), NOTES_FILE);
  const notes = existsSync(notesPath) ? readFileSync(notesPath, "utf8") : "(no progress yet)";
  return [
    `You are iteration ${n} of an autonomous loop working toward ONE goal.`,
    ``,
    `GOAL: ${goal}`,
    ``,
    `Progress so far (from ${NOTES_FILE}):`,
    `"""`,
    notes.slice(-4000),
    `"""`,
    ``,
    `Instructions:`,
    `- Do the next meaningful chunk of work toward the goal. Keep changes small and verifiable.`,
    `- Run the project's tests/build if present; do not leave the tree broken.`,
    `- Append a short dated bullet to ${NOTES_FILE} describing what you did and what's left.`,
    `- When — and ONLY when — the ENTIRE goal is complete AND verified (tests/build green),`,
    `  print this exact token on its own line: ${config.doneSentinel}`,
    `- Do NOT print the token otherwise.`,
  ].join("\n");
}

export function loop(goal, config, flags) {
  if (!goal) die('usage: spawnrun loop "<goal>" [--pr] [--max-iterations N]');
  if (!isGitRepo()) die("`spawnrun loop` must run inside a git repo (its output is a branch + PR).");

  const base = currentBranch() || defaultBranch();
  const ts = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
  const branch = `${config.branchPrefix}${ts}`;

  step(`autonomous loop — goal: ${goal}`);
  console.log(
    dim(
      `  base=${base} branch=${branch} maxIterations=${config.maxIterations} ` +
        `errorThreshold=${config.errorThreshold} maxTurns=${config.maxTurns} pr=${config.openPR}`,
    ),
  );

  if (!createBranch(branch)) die(`could not create branch ${branch}`);
  ok(`working on ${branch} (base ${base} is never modified)`);

  let consecutiveErrors = 0;
  let done = false;
  let i = 0;
  for (; i < config.maxIterations; i++) {
    step(`iteration ${i + 1}/${config.maxIterations}`);
    const { status, stdout } = runOnce(iterationPrompt(goal, config, i + 1), config, {
      capture: true,
    });
    if (stdout) process.stdout.write(stdout.endsWith("\n") ? stdout : stdout + "\n");

    if (status !== 0) {
      consecutiveErrors++;
      warn(`iteration failed (${consecutiveErrors}/${config.errorThreshold} consecutive)`);
      if (consecutiveErrors >= config.errorThreshold) {
        bad("consecutive-error threshold hit — stopping");
        break;
      }
      continue;
    }
    consecutiveErrors = 0;

    if (hasChanges()) commitAll(`spawnrun: iteration ${i + 1} toward "${goal}"`);

    if (stdout.includes(config.doneSentinel)) {
      done = true;
      ok(`goal reported complete at iteration ${i + 1}`);
      break;
    }
  }

  if (!done && i >= config.maxIterations) warn("reached max iterations without a completion signal");

  console.log();
  step("loop finished");
  console.log(dim(`  branch: ${branch} — review the diff before merging (nothing was merged).`));

  if (config.openPR) {
    if (!hasGh()) {
      warn("gh not installed — skipping PR. Push manually: git push -u origin " + branch);
      return;
    }
    if (push(branch)) {
      const body = `Autonomous run toward: **${goal}**\n\nProduced by \`spawnrun loop\`. Review carefully — this was agent-generated and is NOT merged. See ${NOTES_FILE} for the per-iteration log.`;
      const { ok: prOk, url } = openPR({ title: `spawnrun: ${goal}`.slice(0, 72), body, base });
      if (prOk) ok(`PR opened: ${url}`);
      else warn("PR creation failed — push succeeded; open the PR manually.");
    }
  } else {
    console.log(dim("  --pr not set: left as a local branch. Push/PR yourself when ready."));
  }
}
