---
name: safe-autonomous-run
description: Use when the user wants to run Claude Code autonomously / unattended / overnight / "while I sleep" / in a loop, or asks how to do so safely without risking their machine or accidental external actions or surprise API bills. Wraps the `spawnrun` CLI (isolation + subscription-billing guarantee + bounded PR-only loop). TRIGGER on "run this autonomously", "overnight build", "let it run on its own", "ralph loop", "no human in the loop".
---

# safe-autonomous-run

Run Claude Code with no human in the loop, **safely**, via the `spawnrun` CLI. Never launch a bare
`claude --dangerously-skip-permissions` for unattended work — it has no isolation boundary.

## The rules this skill enforces

1. **Isolation is mandatory.** Autonomous runs go through an isolation backend with a deny-by-default
   egress allowlist — `srt` (host OS-sandbox, default; great on macOS) or `--isolation container` (a
   throwaway Docker container; use on Linux VMs, where `srt`-on-host is painful). The built-in Bash
   sandbox alone is insufficient (it constrains only Bash, not MCP servers / hooks / file tools).
2. **Subscription billing, guaranteed.** Never set `ANTHROPIC_API_KEY` for these runs — it silently
   switches to paid per-token API. `spawnrun` refuses to run if it is set.
3. **Bounded + PR-only.** Every run has a turn cap; the loop has a max-iteration and consecutive-error
   cap, works on its own branch, and opens a PR — it never merges to your base branch.

## Workflow

1. `spawnrun doctor` — confirm auth/billing/isolation are safe (exit 0 = go).
2. If it flags problems: `spawnrun setup` (installs srt, pins subscription auth), then re-check.
3. One bounded pass: `spawnrun run "<task>"`.
4. Autonomous loop toward a goal: `spawnrun loop "<goal>" --pr --max-iterations 8`.
5. Review the PR. **A human merges** — the loop never does.

On a Linux VM, add `--isolation container` to steps 2–4 (auth is a subscription token in
`~/.claude.env` from `claude setup-token`; the container firewalls egress to Anthropic-only).

## Do NOT

- Run unattended on an untrusted repo (a malicious repo can exfiltrate creds even under isolation).
- Widen the egress allowlist beyond what the task needs.
- Set `ANTHROPIC_API_KEY` to "make it work" — that's the paid-API trap.
