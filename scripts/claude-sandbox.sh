#!/usr/bin/env bash
# claude-sandbox.sh — clone-only / no-Node fallback for `spawnrun run`.
# Runs one bounded Claude Code pass inside srt isolation on subscription billing.
# The Node CLI (src/) is the primary entrypoint; this mirrors it for bash users.
set -euo pipefail

if [[ "$(id -u)" == "0" ]]; then
  echo "refusing to run as root — run as your normal user so OAuth creds resolve" >&2
  exit 1
fi
command -v srt >/dev/null 2>&1 || { echo "srt not found: npm i -g @anthropic-ai/sandbox-runtime" >&2; exit 1; }

MAX_TURNS="30"
if [[ "${1:-}" == "--max-turns" ]]; then MAX_TURNS="$2"; shift 2; fi
[[ $# -ge 1 ]] || { echo "usage: $0 [--max-turns N] \"<prompt>\"" >&2; exit 2; }
PROMPT="$*"

DEFAULT_ALLOW="api.anthropic.com,claude.ai,*.anthropic.com,registry.npmjs.org,*.npmjs.org,github.com,*.github.com,objects.githubusercontent.com,codeload.github.com"
ALLOW="${ALLOW_DOMAINS:-$DEFAULT_ALLOW}"

SETTINGS="$(mktemp "${TMPDIR:-/tmp}/srt-settings.XXXXXX.json")"
trap 'rm -f "$SETTINGS"' EXIT
DOMAINS_JSON="$(printf '%s' "$ALLOW" | awk -F, '{for(i=1;i<=NF;i++){printf "%s\"%s\"", (i>1?",":""), $i}}')"
cat >"$SETTINGS" <<JSON
{
  "network": { "allowedDomains": [${DOMAINS_JSON}], "deniedDomains": [] },
  "filesystem": {
    "denyRead": ["$HOME/.ssh", "$HOME/.aws"],
    "allowRead": [],
    "allowWrite": [".", "${TMPDIR:-/tmp}", "$HOME/.claude"],
    "denyWrite": [".env", ".env.local", ".env.production", "$HOME/.ssh", "$HOME/.aws"]
  }
}
JSON

echo "▶ sandboxed run (srt) — max-turns=$MAX_TURNS; billing: subscription (API key scrubbed)" >&2
unset ANTHROPIC_API_KEY ANTHROPIC_AUTH_TOKEN
exec srt --settings "$SETTINGS" \
  claude --dangerously-skip-permissions --max-turns "$MAX_TURNS" -p "$PROMPT"
