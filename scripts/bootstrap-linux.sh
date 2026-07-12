#!/usr/bin/env bash
# bootstrap-linux.sh — set up spawnrun on a Linux VM (Hetzner, Fly, DO, …) for
# reliable overnight autonomous runs. Idempotent; additive; sudo only for the
# one OS package (bubblewrap) srt needs on Linux.
#
# Run it ON the VM (e.g. after `ssh you@your-box` over Tailscale):
#   curl -fsSL https://raw.githubusercontent.com/rcmiskin10/spawnrun/main/scripts/bootstrap-linux.sh | bash
#   # or: git clone https://github.com/rcmiskin10/spawnrun && bash spawnrun/scripts/bootstrap-linux.sh
set -euo pipefail

ok(){ printf '  \033[32m✓\033[0m %s\n' "$1"; }
warn(){ printf '  \033[33m⚠\033[0m %s\n' "$1"; }
step(){ printf '\033[1m▶\033[0m %s\n' "$1"; }

[[ "$(uname -s)" == "Linux" ]] || { echo "this bootstrap is for Linux VMs; on macOS just run \`spawnrun setup\`"; exit 1; }
[[ "$(id -u)" != "0" ]] || { echo "run as a normal user (not root) — Claude Code refuses --dangerously-skip-permissions as root"; exit 1; }

step "spawnrun Linux bootstrap"

# 1. bubblewrap — the OS isolation primitive srt uses on Linux (Seatbelt's counterpart).
if command -v bwrap >/dev/null 2>&1; then
  ok "bubblewrap present"
elif command -v apt-get >/dev/null 2>&1; then
  warn "installing bubblewrap (needs sudo)…"
  sudo apt-get update -qq && sudo apt-get install -y bubblewrap && ok "bubblewrap installed"
else
  warn "no apt-get — install 'bubblewrap' with your package manager (dnf/pacman/apk), then re-run"
fi

# 2. Node >=18 (don't auto-install a runtime — instruct, to avoid breaking the box).
if command -v node >/dev/null 2>&1 && [[ "$(node -v | sed 's/v\([0-9]*\).*/\1/')" -ge 18 ]]; then
  ok "node $(node -v)"
else
  warn "Node >=18 required. Install e.g.:  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs"
  exit 1
fi

# 3. Claude Code + gh
command -v claude >/dev/null 2>&1 && ok "claude present" \
  || warn "install Claude Code:  npm i -g @anthropic-ai/claude-code   (then run \`claude\` to log in)"
command -v gh >/dev/null 2>&1 && ok "gh present" || warn "install gh for --pr loops:  https://cli.github.com"

# 4. srt + spawnrun
command -v srt >/dev/null 2>&1 && ok "srt present" \
  || { warn "installing srt…"; npm i -g @anthropic-ai/sandbox-runtime && ok "srt installed"; }
command -v spawnrun >/dev/null 2>&1 && ok "spawnrun present" \
  || { warn "installing spawnrun…"; npm i -g spawnrun 2>/dev/null && ok "spawnrun installed" \
        || warn "spawnrun not on npm yet — clone it: git clone https://github.com/rcmiskin10/spawnrun"; }

echo
step "next (on the VM):"
echo "  1. claude                     # log in once — subscription OAuth (device code). Do NOT set ANTHROPIC_API_KEY."
echo "  2. spawnrun setup && spawnrun doctor   # pin billing + confirm safe (exit 0)"
echo "  3. clone the repo you want worked on, cd into it"
echo "  4. overnight, PR-only, on a schedule:"
echo '       spawnrun schedule "<goal>" --cron "0 2 * * *" --pr --install'
echo "  5. review the PRs in the morning — nothing merges without you."
echo
warn "Tailscale = secure SSH access to this box (keep it off the public internet). The box still"
warn "needs outbound access to api.anthropic.com + github (both in spawnrun's egress allowlist)."
warn "Keep long-lived cloud creds OFF this box; use a fine-grained GitHub token scoped to the repo."
