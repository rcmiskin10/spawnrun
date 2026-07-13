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

# 1. srt host-isolation deps: bubblewrap (the Seatbelt counterpart) + ripgrep + socat
#    (srt shells out to rg and socat; missing them fails the sandbox at run time).
SRT_PKGS=""
command -v bwrap >/dev/null 2>&1 || SRT_PKGS="$SRT_PKGS bubblewrap"
command -v rg    >/dev/null 2>&1 || SRT_PKGS="$SRT_PKGS ripgrep"
command -v socat >/dev/null 2>&1 || SRT_PKGS="$SRT_PKGS socat"
if [[ -z "$SRT_PKGS" ]]; then
  ok "srt deps present (bubblewrap, ripgrep, socat)"
elif command -v apt-get >/dev/null 2>&1; then
  warn "installing srt deps (needs sudo):$SRT_PKGS"
  sudo apt-get update -qq && sudo apt-get install -y $SRT_PKGS && ok "srt deps installed"
else
  warn "no apt-get — install these with your package manager, then re-run:$SRT_PKGS"
fi

# 1b. Ubuntu 24.04 restricts unprivileged user namespaces, which blocks bwrap
#     ("RTM_NEWADDR Operation not permitted"). A scoped AppArmor profile fixes it.
if [[ -f /etc/os-release ]] && grep -q 'VERSION_ID="24.04"' /etc/os-release 2>/dev/null; then
  if [[ "$(sysctl -n kernel.apparmor_restrict_unprivileged_userns 2>/dev/null || echo 0)" == "1" ]] \
     && [[ ! -f /etc/apparmor.d/bwrap ]] && command -v bwrap >/dev/null 2>&1; then
    warn "Ubuntu 24.04 userns restriction detected — installing a bwrap AppArmor profile (sudo)…"
    printf 'abi <abi/4.0>,\ninclude <tunables/global>\nprofile bwrap /usr/bin/bwrap flags=(unconfined) {\n  userns,\n  include if exists <local/bwrap>\n}\n' \
      | sudo tee /etc/apparmor.d/bwrap >/dev/null \
      && sudo systemctl reload apparmor 2>/dev/null \
      && ok "bwrap AppArmor profile installed" \
      || warn "could not install the profile — see the srt#74 workaround, or use --isolation container"
  fi
fi

# 1c. Docker — the alternative isolation backend (recommended on Linux VMs where
#     srt-on-host is painful). spawnrun's --isolation container runs claude inside it.
if command -v docker >/dev/null 2>&1; then
  ok "docker present (enables --isolation container)"
else
  warn "docker not found — optional, but recommended on Linux: enables \`spawnrun … --isolation container\`"
  warn "  install: https://docs.docker.com/engine/install/  (then add your user to the 'docker' group)"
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
step "next (on the VM) — pick ONE isolation backend:"
echo
echo "  A) container isolation (recommended on Linux):"
echo "     1. claude setup-token       # mint a subscription token (Pro/Max)"
echo '     2. printf "CLAUDE_CODE_OAUTH_TOKEN=%s\n" "<token>" > ~/.claude.env && chmod 600 ~/.claude.env'
echo "     3. spawnrun setup --isolation container && spawnrun doctor --isolation container"
echo '     4. spawnrun schedule "<goal>" --cron "0 2 * * *" --pr --install --isolation container'
echo
echo "  B) srt host isolation:"
echo "     1. claude                   # log in once (subscription OAuth device code). Do NOT set ANTHROPIC_API_KEY."
echo "     2. spawnrun setup && spawnrun doctor"
echo '     3. spawnrun schedule "<goal>" --cron "0 2 * * *" --pr --install'
echo
echo "  Then: clone the repo you want worked on, cd into it. Review the PRs in the morning —"
echo "  nothing merges without you."
echo
warn "Tailscale = secure SSH access to this box (keep it off the public internet). The box still"
warn "needs outbound access to api.anthropic.com + github (both in spawnrun's egress allowlist)."
warn "Keep long-lived cloud creds OFF this box; use a fine-grained GitHub token scoped to the repo."
