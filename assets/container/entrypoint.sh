#!/usr/bin/env bash
# 1) lock egress (as root, needs NET_ADMIN), 2) drop to the run user, 3) exec CMD.
# RUN_AS defaults to the image's `node` user; spawnrun passes the HOST uid:gid so
# the mounted repo (owned by the host user) stays writable regardless of host uid.
set -euo pipefail

/usr/local/bin/init-firewall.sh

RUN_AS="${RUN_AS:-node}"
export HOME="${AGENT_HOME:-/home/node}"
mkdir -p "$HOME"
chown -R "$RUN_AS" "$HOME" 2>/dev/null || true

exec gosu "$RUN_AS" "$@"
